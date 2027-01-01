'use strict';
// Onaylı mevzuat güncellemeleri (mevzuat-override.json): birleştirme, tür ve mantık denetimi, dosya şeması, açılış yolu ve tabloyu okuyan hesaplar. Ağ ve disk yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const O = require('../renderer/mevzuat_override.js');
const T = require('../renderer/tr_muhasebe_2026.js');
const { sayfaAc, src } = require('./sahte_sayfa.js');

const Y = T.HAD_YERLESIK; // uygulamayla gelen tablo
const URL_RG = 'https://www.resmigazete.gov.tr/eskiler/2027/06/20270630-1.htm';
// Onaylanmış kayıt. temel: onay anındaki yerleşik değer
const K = (anahtar, deger, baslangic = '2027-07-01', ek = {}) => ({ anahtar, deger, baslangic, bitis: null, kaynak: 'Deneme Tebliği (RG 30.06.2027/33650)', url: URL_RG, onay: '2027-06-30', temel: O.kesinDeger(Y, anahtar, baslangic), ...ek });
const ucret = (brut, baslangic, ek) => [K('ucret.brut', brut, baslangic, ek), ...O.TURET.filter((t) => t.kok === 'ucret.brut').map((t) => K(t.anahtar, t.hesap(brut), baslangic, ek))]; // asgari ücret ve ona bağlı dört kalem
const dosya = (kayitlar, ek = {}) => JSON.stringify({ sema: 1, guncelleme: '2027-06-30', kayitlar, ...ek });
const gunler = (hadler, anahtar, l) => l.map((g) => O.kesinDeger(hadler, anahtar, g));
const denetle = (anahtar, deger, gun = '2027-07-01') => O.degerDenetle(anahtar, Y[anahtar], deger, gun);
const duzle = (x) => JSON.parse(JSON.stringify(x)); // başka vm bağlamından gelen değer
// Sayfadaki gerçek açılış yolu: önce override modülü, sonra tablo; dosyanın metni köprüden eşzamanlı gelir
function acilis(metin) {
  const ctx = vm.createContext({ copilot: { mevzuatOverrideSync: () => metin } }); ctx.self = ctx.window = ctx;
  for (const f of ['renderer/mevzuat_override.js', 'renderer/tr_muhasebe_2026.js']) vm.runInContext(src(f), ctx, { filename: f });
  return ctx.TR_MUHASEBE_2026;
}

/* ---------- Birleştirme ---------- */
test('Dosya yoksa tablo yerleşik tablonun kendisidir; köprüsüz ortamda (telefon, Node) ve köprü hatasında da öyledir', () => {
  const r = O.yukle(Y, null); assert.equal(r.hadler, Y); assert.deepEqual([r.var, r.hata, r.uygulanan, r.atlanan], [false, '', [], []]);
  assert.equal(T.HADLER, Y); assert.deepEqual([T.HAD_ONAYLI.var, T.HAD_ONAYLI.hata], [false, '']);
  for (const kok of [undefined, null, {}, { copilot: {} }, { copilot: { mevzuatOverrideSync: () => { throw new Error('köprü yok'); } } }, { copilot: { mevzuatOverrideSync: () => ({}) } }]) assert.equal(O.acilis(kok), null);
  assert.deepEqual([O.acilis({ copilot: { mevzuatOverrideSync: () => '' } }), O.yukle(Y, '').hata], ['', 'Dosya boş ya da okunamıyor.'], 'var ama okunamayan dosya sessizce yok sayılmaz');
});

test('Açılış: geçerli dosya yerleşik değerlerin üzerine birleşir; yalnız onaylanan kalem ve günler değişir, yerleşik tablo bozulmaz', () => {
  const once = JSON.stringify(Y); const A = acilis(dosya([K('stopaj.kira', 18, '2027-02-01'), K('vuk.usulsuzluk', 21700, '2027-01-01', { bitis: '2027-12-31' }), ...ucret(50000, '2027-07-01', { bitis: '2027-12-31' })]));
  assert.deepEqual([A.HAD_ONAYLI.var, A.HAD_ONAYLI.hata, A.HAD_ONAYLI.uygulanan.length, A.HAD_ONAYLI.atlanan.length, A.HAD_ONAYLI.guncelleme], [true, '', 7, 0, '2027-06-30']);
  const oku = (a, l) => l.map((g) => A.hadDegeri(a, g)); assert.deepEqual(oku('stopaj.kira', ['2026-06-01', '2027-01-31', '2027-02-01', '2029-01-01']), [20, 20, 18, 18]);
  assert.deepEqual(oku('ucret.brut', ['2026-12-31', '2027-06-30', '2027-07-01', '2027-12-31']), [33030, 42966, 50000, 50000]); assert.deepEqual([A.hadBul('ucret.brut', '2028-01-01'), A.hadDegeri('sgk.tavan', '2027-08-15'), A.hadDegeri('ucret.net', '2027-08-15')], [null, 450000, 42500]);
  const k = A.hadBul('stopaj.kira', '2027-03-01'); assert.deepEqual([k.durum, k.onayli, k.kaynak], ['kesin', true, 'Deneme Tebliği (RG 30.06.2027/33650) · onaylı güncelleme']);
  const bekleyen = (M) => M.hadDurumu(2027).bekliyor.map((x) => x.anahtar); assert.ok(bekleyen(T).includes('vuk.usulsuzluk') && !bekleyen(A).includes('vuk.usulsuzluk')); assert.ok(A.hadDurumu(2027).kesin.some((x) => x.anahtar === 'vuk.usulsuzluk' && x.deger === 21700), 'onaylanan tutar artık "tebliğ bekleniyor" listesinde değildir');
  const degisen = Object.keys(Y).filter((a) => JSON.stringify(A.HADLER[a]) !== JSON.stringify(Y[a])); assert.deepEqual(degisen.sort(), ['sgk.taban', 'sgk.tavan', 'stopaj.kira', 'ucret.brut', 'ucret.gunluk', 'ucret.net', 'vuk.usulsuzluk']);
  assert.equal(JSON.stringify(A.HAD_YERLESIK), once); assert.equal(JSON.stringify(Y), once); assert.ok(Object.isFrozen(A.HADLER) && Object.isFrozen(A.HADLER['stopaj.kira'].kayit[1]) && Object.isFrozen(A.HAD_ONAYLI.uygulanan), 'birleşik tablo da donuktur');
});

test('Yerleştirme: kayıt günün kaydını böler, süresi bitince önceki değer geri gelir, ileri tarihli kaydın üzerine binmez; dosyadaki sıra sonucu değiştirmez', () => {
  const a = O.birlestir(Y, [K('vuk.demirbas', 20000, '2027-04-01', { bitis: '2027-06-30' })]); assert.deepEqual(gunler(a.hadler, 'vuk.demirbas', ['2027-03-31', '2027-04-01', '2027-06-30', '2027-07-01', '2028-01-01']), [15000, 20000, 20000, 15000, null]);
  const b = O.birlestir(Y, [K('vuk.earsiv', 6000, '2027-07-01')]); assert.deepEqual(gunler(b.hadler, 'vuk.earsiv', ['2027-06-30', '2027-07-01', '2027-12-31', '2028-01-01']), [5000, 6000, 6000, 0], '2028 için işlenmiş kural yerinde kalır');
  const l = [K('stopaj.kira', 18, '2027-02-01'), K('stopaj.kira', 17, '2027-09-01', { onay: '2027-08-01' }), K('kv.genel', 24, '2027-01-01')]; const c = O.birlestir(Y, l); assert.deepEqual(gunler(c.hadler, 'stopaj.kira', ['2027-01-31', '2027-02-01', '2027-08-31', '2027-09-01']), [20, 18, 18, 17]); assert.deepEqual(O.birlestir(Y, [...l].reverse()).hadler, c.hadler);
  // Bütün değiştirilebilir kalemler ve rastgele günler: liste sıralı ve çakışmasız kalır, onay aralığının dışındaki hiçbir gün değişmez
  let t = 7; const rast = (n) => { t = (Math.imul(t, 1103515245) + 12345) >>> 0; return Math.floor(t / 4294967296 * n); }; let n = 0;
  for (const [anahtar, h] of Object.entries(Y)) {
    if (O.kilit(anahtar, h) || O.GRUP.some((g) => g.kalem.includes(anahtar))) continue;
    for (let i = 0; i < 12; i++) {
      const bas = O.gunEkle('2027-01-01', rast(500)); const bitis = rast(2) ? O.gunEkle(bas, rast(300)) : null; const r = O.birlestir(Y, [K(anahtar, O.ornek(h, bas), bas, { bitis, onay: '2027-06-30' })]); assert.equal(r.hata, '', anahtar); n++;
      const L = r.hadler[anahtar].kayit; L.forEach((x, j) => { assert.ok(!x.bitis || x.baslangic <= x.bitis, anahtar); assert.equal(x.yil, Number(x.baslangic.slice(0, 4))); if (j) assert.ok(L[j - 1].bitis && L[j - 1].bitis < x.baslangic, `${anahtar}: çakışan kayıt`); });
      const sonraki = h.kayit.find((x) => x.baslangic > bas); const son = [bitis, sonraki && O.gunEkle(sonraki.baslangic, -1)].filter(Boolean).sort()[0] || '9999-12-31';
      for (const g of ['2026-05-05', '2026-12-31', O.gunEkle(bas, -1), bas, O.gunEkle(bas, 40), '2027-12-31', '2028-01-01', '2028-06-01', '2029-01-01']) { const ic = g >= bas && g <= son; assert.deepEqual(O.kesinDeger(r.hadler, anahtar, g), ic ? O.ornek(h, bas) : O.kesinDeger(Y, anahtar, g), `${anahtar} ${bas}–${bitis} günü ${g}`); }
    }
  }
  assert.ok(n > 400, String(n));
});

test('Çakışan onaylar: günün değeri en geç başlayan onayındır; süresi bitince önceki onaya, o da bittiyse yerleşik değere dönülür', () => {
  const kira = (l, g) => gunler(O.birlestir(Y, l.map(([d, b, bitis = null]) => K('stopaj.kira', d, b, { bitis }))).hadler, 'stopaj.kira', g);
  assert.deepEqual(kira([[15, '2027-02-01', '2027-07-31'], [10, '2027-06-01', '2027-12-31']], ['2027-01-31', '2027-02-01', '2027-05-31', '2027-06-01', '2027-07-31', '2027-08-01', '2027-12-31', '2028-01-01']), [20, 15, 15, 10, 10, 10, 10, 20], 'ilk onayın bitişi ikincisini kesmez');
  assert.deepEqual(kira([[15, '2027-02-01', '2027-07-31'], [10, '2027-06-01']], ['2027-05-31', '2027-07-31', '2027-08-01', '2029-01-01']), [15, 10, 10, 10], 'süresiz karar, önceki süreli onayla birlikte bitmez'); assert.deepEqual(kira([[15, '2027-02-01'], [10, '2027-06-01', '2027-07-31']], ['2027-05-31', '2027-07-31', '2027-08-01', '2029-01-01']), [15, 10, 15, 15], 'süreli onay bitince süresiz olan geri gelir');
  // Birleştirme kodunu kullanmayan ikinci bir kural, rastgele onay kümelerinde aynı sonucu vermelidir: günü kapsayan en geç başlamış onay; araya yerleşik tablonun ileri tarihli kaydı girdiyse yerleşik değer
  let t = 11; const rast = (n) => { t = (Math.imul(t, 1103515245) + 12345) >>> 0; return Math.floor(t / 4294967296 * n); }; const kalem = Object.keys(Y).filter((a) => !O.kilit(a, Y[a]) && !O.GRUP.some((g) => g.kalem.includes(a)) && typeof O.ornek(Y[a], '2027-06-01') === 'number'); let n = 0;
  for (let i = 0; i < 500; i++) {
    const a = kalem[i % kalem.length]; const h = Y[a]; const baz = O.ornek(h, '2027-06-01'); const l = new Map(); for (let j = 0; j < 4; j++) { const b = O.gunEkle('2027-01-01', rast(450)); l.set(b, K(a, Math.round(baz * (0.7 + 0.05 * (j + 1 + rast(5))) * 100) / 100, b, { bitis: rast(3) ? O.gunEkle(b, rast(260)) : null })); }
    const r = O.birlestir(Y, [...l.values()]); assert.deepEqual([r.hata, r.atlanan], ['', []], a); const kural = (g) => { const k = [...l.values()].filter((x) => x.baslangic <= g && (!x.bitis || x.bitis >= g) && !h.kayit.some((y) => y.baslangic > x.baslangic && y.baslangic <= g)).sort((p, q) => (p.baslangic < q.baslangic ? 1 : -1))[0]; return k ? k.deger : O.kesinDeger(Y, a, g); };
    for (const g of new Set(['2026-12-31', '2027-12-31', '2028-01-01', '2029-06-01', ...[...l.values()].flatMap((x) => [x.baslangic, x.bitis || '2028-06-01']).flatMap((x) => [-1, 0, 1].map((k) => O.gunEkle(x, k)))])) { n++; assert.equal(O.kesinDeger(r.hadler, a, g), kural(g), `${a} ${g}: ${JSON.stringify([...l.values()].map((x) => [x.deger, x.baslangic, x.bitis]))}`); }
  }
  assert.ok(n > 5000, String(n));
});

test('Uygulamanın yeni sürümü bir kalemi güncellediyse eski onay o kalemde geçersizdir; bilinmeyen kalem dosyayı düşürmez', () => {
  const r = O.birlestir(Y, [K('vuk.demirbas', 18000, '2027-01-01', { temel: 12345 }), K('binek.kira', 58000, '2027-01-01', { temel: null }), K('yok.kalem', 5, '2027-01-01', { temel: null }), K('constructor', 5, '2027-01-01', { temel: null }), K('__proto__', 5, '2027-01-01', { temel: null }), K('kv.genel', 24)]);
  assert.equal(r.hata, ''); assert.deepEqual(r.uygulanan.map((x) => [x.anahtar, x.metin]), [['kv.genel', '%24']]); assert.deepEqual(gunler(r.hadler, 'vuk.demirbas', ['2027-01-01']), [15000]);
  const neden = Object.fromEntries(r.atlanan.map((x) => [x.anahtar, x.neden])); assert.equal(neden['vuk.demirbas'], 'uygulamanın yeni sürümü bu kalemi güncelledi'); assert.equal(neden['binek.kira'], 'değer artık uygulamanın kendi tablosunda'); assert.equal(r.atlanan.filter((x) => x.neden === 'uygulamanın bu sürümünde böyle bir kalem yok').length, 3);
  assert.deepEqual(r.atlanan.filter((x) => x.tabloda).map((x) => [x.anahtar, x.onay, x.baslangic]), [['binek.kira', '2027-06-30', '2027-01-01']], 'yalnız değeri tabloya girmiş kayıt kayıpsızdır');
  assert.equal({}.deger, undefined); assert.equal(Object.getPrototypeOf(r.hadler), Object.prototype);
});

/* ---------- Tür ve mantık denetimi ---------- */
test('Sayısal alana metin, boş değer, liste ya da nesne yazılamaz: kayıt reddedilir, tablo değişmez', () => {
  for (const [v, tur] of [['15000', 'metin'], ['elli bin', 'metin'], ['15.000,00', 'metin'], ['', 'metin'], [null, 'boş değer'], [undefined, 'boş değer'], [true, 'doğru/yanlış değeri'], [[15000], 'liste'], [{ tutar: 15000 }, 'nesne'], [NaN, 'geçersiz sayı'], [Infinity, 'geçersiz sayı']]) {
    const d = denetle('vuk.demirbas', v); assert.equal(d.hata, `${Y['vuk.demirbas'].ad}: sayı olmalı, ${tur} geldi.`); assert.equal(d.deger, null);
    const r = O.birlestir(Y, [K('kv.genel', 24), K('vuk.demirbas', v)]); assert.equal(r.hadler, Y, 'tek geçersiz kayıt dosyanın tamamını düşürür: yarısı uygulanmış mevzuat olmaz'); assert.deepEqual(r.uygulanan, []); assert.match(r.hata, /sayı olmalı/);
  }
  const buyuk = dosya([K('vuk.demirbas', 15000)]).replace('"deger":15000', '"deger":1e999'); assert.match(O.yukle(Y, buyuk).hata, /geçersiz sayı/, 'JSON içindeki 1e999 sonsuzdur');
  const A = acilis(dosya([K('vuk.demirbas', 'elli bin')])); assert.match(A.HAD_ONAYLI.hata, /sayı olmalı, metin geldi/); assert.equal(A.hadDegeri('vuk.demirbas', '2027-07-01'), 15000);
});

test('Mantıksız değer reddedilir; olağan dışı ama olası değer uyarıyla gelir', () => {
  const H = (a, v, re) => assert.match(denetle(a, v).hata, re, `${a} ${v}`);
  H('vuk.demirbas', 0, /sıfırdan büyük/); H('vuk.demirbas', -15000, /sıfırdan büyük/); H('vuk.demirbas', 1500000, /mantıksız/); H('vuk.demirbas', 150, /mantıksız/); H('vuk.demirbas', 15, /mantıksız/); H('vuk.demirbas', 15000.123, /en çok iki ondalık/); H('vuk.demirbas', 1e15, /olamaz/);
  H('stopaj.kira', 0.2, /mantıksız/); H('stopaj.kira', 120, /%120 olamaz/); H('stopaj.kira', 2, /mantıksız/); H('stopaj.kira', -5, /sıfırdan büyük/); H('stopaj.kira', 100, /%100 olamaz/); H('stopaj.kira', 75, /%75 olamaz/); H('kv.genel', 61, /%61 olamaz/); H('damga.sozlesme', 0.00948, /en çok iki ondalık/); H('damga.sozlesme', 0.95, /mantıksız/); H('damga.sozlesme', 948, /olamaz/); H('kv.genel', 0, /sıfırdan büyük/);
  for (const [a, v] of [['vuk.demirbas', 18000], ['stopaj.kira', 18], ['damga.sozlesme', 9.58], ['kv.genel', 26]]) assert.deepEqual(denetle(a, v), { hata: '', uyari: '', deger: v });
  for (const [a, v] of [['vuk.demirbas', 30000], ['vuk.demirbas', 14000], ['stopaj.kira', 10], ['konaklama', 2], ['konaklama', 0], ['vuk.earsiv', 0], ['stopaj.karPayi', 0], ['vuk.ydo', 122.93], ['ibkb.satis', 80], ['vuk.tevsik', 125000]]) { const d = denetle(a, v); assert.equal(d.hata, '', `${a} ${v}`); assert.match(d.uyari, /^Olağan dışı değişim: .+ Resmî metni açıp kontrol et\.$/); assert.equal(d.deger, v); }
  assert.match(denetle('ucret.destek', 2270, '2027-01-01').hata, /^$/, 'yerleşik değeri olmayan kalem tablodaki öneriyle karşılaştırılır'); assert.match(denetle('ucret.destek', 227000, '2027-01-01').hata, /mantıksız/);
});

test('Yanlış girilmiş önceki onay doğru değeri engellemez: değer önceki onaya göre mantıksızsa yerleşik değere göre yeniden bakılır', () => {
  const bir = (l) => { const r = O.birlestir(Y, l); return [r.hata, gunler(r.hadler, 'stopaj.kira', ['2027-01-31', '2027-02-01', '2027-03-01'])]; }; assert.match(O.degerDenetle('stopaj.kira', { ...Y['stopaj.kira'], kayit: [{ ...Y['stopaj.kira'].kayit[0], deger: 4 }] }, 25, '2027-03-01').hata, /mantıksız/);
  assert.deepEqual(bir([K('stopaj.kira', 4, '2027-02-01'), K('stopaj.kira', 25, '2027-03-01')]), ['', [20, 4, 25]]); const [hata, ayni] = bir([K('stopaj.kira', 4, '2027-02-01'), K('stopaj.kira', 0.5, '2027-03-01')]); assert.match(hata, /mantıksız/, 'ikisine göre de mantıksızsa reddedilir'); assert.deepEqual(ayni, [20, 20, 20]);
});

test('Tarife ve çok alanlı hadler tabloyla aynı yapıda olmalıdır; kabul edilen değer yalnız beklenen alanları taşır', () => {
  const iyi = [[0, 15], [260000, 20], [540000, 27], [1400000, 35], [7000000, 40]]; const t = (f) => { const v = duzle(iyi); return denetle('gv.tarife', f(v) || v).hata; }; assert.deepEqual(denetle('gv.tarife', iyi), { hata: '', uyari: '', deger: iyi });
  assert.match(t((v) => v.slice(0, 4)), /5 basamak olmalı, 4 geldi/); assert.match(t((v) => [...v, [9000000, 45]]), /5 basamak olmalı, 6 geldi/); assert.match(t(() => 15), /liste olmalı/); assert.match(t(() => ({ 0: [0, 15] })), /liste olmalı, nesne geldi/);
  assert.match(t((v) => { v[0][0] = 1000; }), /0'dan başlamalı/); assert.match(t((v) => { v[2][0] = 250000; }), /küçükten büyüğe/); assert.match(t((v) => { v[3][1] = 27; }), /küçükten büyüğe/); assert.match(t((v) => { v[1][0] = '260000'; }), /2\. basamak tutarı: sayı olmalı, metin geldi/); assert.match(t((v) => { v[1] = [260000]; }), /2 basamak olmalı, 1 geldi/); assert.match(t((v) => { v[4][1] = 400; }), /olamaz/);
  const b = { alis: 3600000, satis: 5100000, hizmet: 1700000 }; const B = (v) => denetle('vuk.bilanco', v); assert.deepEqual(B({ hizmet: 1700000, satis: 5100000, alis: 3600000 }), { hata: '', uyari: '', deger: b });
  for (const v of [{ alis: 3600000, satis: 5100000 }, { ...b, ek: 1 }, { alis: 3600000, satis: 5100000, hizmetler: 1700000 }, JSON.parse('{"alis":3600000,"satis":5100000,"__proto__":1700000}')]) assert.match(B(v).hata, /alanlar alış, satış, hizmet olmalı/); assert.match(B({ ...b, satis: '5,1 milyon' }).hata, /satış: sayı olmalı, metin geldi/); assert.match(B([3600000, 5100000, 1700000]).hata, /alanlı değer olmalı, liste geldi/);
  const viv = duzle(O.ornek(Y.viv, '2026-06-01')); assert.equal(denetle('viv', viv).hata, ''); const bozuk = duzle(viv); bozuk.veraset = [...bozuk.veraset].reverse(); assert.match(denetle('viv', bozuk).hata, /küçükten büyüğe|mantıksız/);
});

test('Sınırlar gerçek değişiklikleri engellemez: tablodaki 2026 → 2027 geçişlerinin tamamı denetimden geçer', () => {
  let n = 0; for (const [anahtar, h] of Object.entries(Y)) {
    if (O.kilit(anahtar, h)) continue; const kesin = h.kayit.filter((k) => k.durum === 'kesin');
    kesin.slice(1).forEach((k, i) => { const d = O.degerDenetle(anahtar, { ...h, kayit: kesin.slice(0, i + 1) }, k.deger, k.baslangic); assert.equal(d.hata, '', anahtar); assert.deepEqual(d.deger, k.deger); n++; });
  }
  assert.ok(n >= 15, String(n)); for (const y of ['2026-06-01', '2027-06-01']) assert.equal(O.iliskiHatasi(Object.fromEntries(Object.entries(Y).map(([a, h]) => [a, { ...h, kayit: h.kayit.filter((k) => k.baslangic <= y) }]))), '', 'yerleşik tablo ilişki kurallarına uyar');
});

test('Kilit: fiş şablonlarına gömülü oranlar ve sayı olmayan kurallar bu yolla değişmez; yeni eklenen kalem bilerek sınıflanır', () => {
  assert.deepEqual(Object.keys(Y).filter((a) => O.kilit(a, Y[a])).sort(), ['binek.kkeg', 'harc.tarife', 'kdv.oranlar', 'kdv.sorumlu', 'kv.uretim', 'sgk.genelPuan', 'sgk.imalatPuan', 'vuk.bilgiFisi', 'vuk.enflasyon']);
  for (const [a, v] of [['kdv.oranlar', [22, 10, 1]], ['kdv.sorumlu', 22], ['binek.kkeg', 40], ['vuk.enflasyon', 'uygulanıyor'], ['kv.uretim', { oran: 10, zirai: true, haric: [] }]]) { assert.match(denetle(a, v).hata, /bu yolla değiştirilemez/); assert.equal(O.birlestir(Y, [K(a, v)]).hadler, Y); }
});

test('Birlikte değişen kalemler tek başına uygulanmaz: asgari ücret ve SGK sınırları, iki ücret tarifesi, fatura ve tevkifat sınırı', () => {
  const H = (l, re) => { const r = O.birlestir(Y, l); assert.match(r.hata, re); assert.match(r.hata, /Bu kalemler birlikte değişir\.$/); assert.equal(r.hadler, Y); };
  H([K('ucret.brut', 50000)], /^Asgari ücret ve SGK sınırları 01\.07\.2027 günü uyuşmuyor/); H([K('kv.genel', 24), ...ucret(50000).slice(0, 4)], /uyuşmuyor/); H(ucret(50000).map((k) => (k.anahtar === 'ucret.net' ? { ...k, deger: 44000 } : k)), /net ücret brütün %85'i değil/);
  assert.equal(O.birlestir(Y, ucret(50000)).hata, ''); assert.equal(O.birlestir(Y, ucret(50000).map((k) => (k.anahtar === 'sgk.tavan' ? { ...k, deger: 375000 } : k))).hata, '', 'tavan katsayısı kararla değişebilir');
  const g = [[0, 15], [260000, 20], [540000, 27], [1400000, 35], [7000000, 40]]; const u = [[0, 15], [260000, 20], [540000, 27], [2100000, 35], [7000000, 40]]; assert.equal(O.birlestir(Y, [K('gv.tarife', g), K('gv.tarifeUcret', u)]).hata, ''); H([K('gv.tarife', g)], /dilim sınırları uyuşmuyor/);
  H([K('gv.tarife', g), K('gv.tarifeUcret', u.map((x, i) => (i === 1 ? [260000, 21] : x)))], /oranları farklı/); H([K('vuk.fatura', 16000)], /tevkifat alt sınırı/); assert.equal(O.birlestir(Y, [K('vuk.fatura', 16000), K('kdv.tevkifatAlt', 16000)]).hata, '');
});

/* ---------- Dosya şeması ---------- */
test('Dosya şeması: bozuk, eksik, yinelenen ya da aşırı büyük dosya bütünüyle yok sayılır, nedeni yazılır ve hiçbir girdi fırlatmaz', () => {
  const k = K('kv.genel', 24); const bir = (ek) => dosya([{ ...k, ...ek }]); const eksik = (a) => { const x = { ...k }; delete x[a]; return dosya([x]); };
  const T_ = [['', /boş/], ['   \n', /boş/], [5, /okunamıyor/], ['{', /JSON okunamadı/], ['{"sema":1,"kayitlar":[', /JSON okunamadı/], ['null', /Şema sürümü 1 olmalı/], ['[]', /Şema sürümü/], ['"metin"', /Şema sürümü/], ['{}', /Şema sürümü/], [dosya([k], { sema: 2 }), /Şema sürümü/], [dosya([k], { sema: '1' }), /Şema sürümü/],
    [dosya({ 0: k }), /"kayitlar" listesi geçersiz/], [dosya(Array.from({ length: 301 }, () => k)), /"kayitlar" listesi geçersiz/], [dosya([k], { ek: 'x'.repeat(500001) }), /beklenenden büyük/], [dosya([k, null]), /2\. kayıt: nesne olmalı/], [dosya([[k]]), /1\. kayıt: nesne olmalı/], [dosya([k, K('kv.genel', 23)]), /iki kez yazılmış/],
    ...['anahtar', 'baslangic', 'bitis', 'kaynak', 'url', 'onay', 'deger', 'temel'].map((a) => [eksik(a), new RegExp(`"${a}"`)]), [bir({ anahtar: 5 }), /"anahtar"/], [bir({ anahtar: 'a'.repeat(61) }), /"anahtar"/],
    [bir({ baslangic: '2027-02-30' }), /"baslangic" günü geçersiz/], [bir({ baslangic: '01.07.2027' }), /"baslangic"/], [bir({ baslangic: '2026-12-31' }), /"baslangic"/], [bir({ baslangic: '2100-01-01' }), /"baslangic"/], [bir({ bitis: '2027-06-30' }), /"bitis"/], [bir({ bitis: '' }), /"bitis"/], [bir({ bitis: '2100-01-01' }), /"bitis"/], [bir({ bitis: '9999-12-31' }), /"bitis"/], [bir({ onay: 'dün' }), /"onay"/],
    [bir({ kaynak: ' ' }), /"kaynak"/], [bir({ kaynak: 'a\nb' }), /"kaynak"/], [bir({ kaynak: 'a'.repeat(301) }), /"kaynak"/], [bir({ url: 'http://www.gib.gov.tr/a' }), /"url"/], [bir({ url: 'javascript:alert(1)' }), /"url"/]];
  assert.equal(O.yukle(Y, bir({ baslangic: '2031-01-01' })).hata, '', 'eski bir onayın kalan günleri yıllar sonra başlayabilir');
  for (const [metin, re] of T_) { const r = O.yukle(Y, metin); assert.match(r.hata, re, String(metin).slice(0, 80)); assert.equal(r.hadler, Y); assert.deepEqual([r.var, r.uygulanan], [true, []]); }
  for (const m of ['{', dosya([K('ucret.brut', 50000)]), dosya([K('vuk.demirbas', 'x')])]) { const A = acilis(m); assert.ok(A.HAD_ONAYLI.hata); assert.deepEqual(duzle(A.HADLER), duzle(Y)); assert.equal(A.hadDegeri('ucret.brut', '2027-07-01'), 42966, 'bozuk dosya uygulamanın açılmasını engellemez'); }
});

test('Yazılan dosya aynen geri okunur: kayıt, yazım ve BOM farkı değeri değiştirmez', () => {
  const l = [...ucret(50000, '2027-07-01', { bitis: '2027-12-31' }), K('turizm', { konaklama: 8, yeme: 8, deniz: 8, acente: 0.8 })]; const m = O.dosyaMetni(l, '2027-06-30'); assert.deepEqual(O.coz(m), { kayitlar: l, guncelleme: '2027-06-30', hata: '' }); assert.deepEqual(O.coz(`\uFEFF${m}`).kayitlar, l); assert.equal(O.yukle(Y, m).uygulanan.length, 6); assert.deepEqual(O.yukle(Y, dosya([])).uygulanan, [], 'boş liste geçerlidir'); const isaret = (v) => { const x = O.yukle(Y, dosya([K('stopaj.kira', 18, '2027-02-01', { parca: v })])); return [x.hata, x.hadler['stopaj.kira'].kayit.find((k) => k.onayli).parca, Object.hasOwn(O.coz(dosya([K('stopaj.kira', 18, '2027-02-01', { parca: v })])).kayitlar[0], 'parca')]; }; assert.deepEqual([true, undefined, false, 'true', 1].map(isaret), [['', true, true], ...Array(4).fill(['', false, false])], 'bölünmüş onayın işareti yalnız true ise okunur, kaydı geçersiz kılmaz');
  assert.deepEqual([O.bitisOner(Y['vuk.demirbas'], '2027-07-01', null), O.bitisOner(Y['stopaj.kira'], '2027-07-01', null), O.bitisOner(Y['vuk.ydo'], '2027-11-27', null), O.bitisOner(Y['stopaj.kira'], '2027-07-01', '2027-09-30')], ['2027-12-31', null, '2027-12-31', '2027-09-30'], 'yıllık tutar yıl sonunda biter, oran süresizdir'); assert.deepEqual([['ibkb.satis', '2027-01-15', ''], ['ibkb.satis', '2027-01-15', '2027-01-10'], ['ibkb.satis', '2027-01-15', '2027-03-10'], ['ibkb.satis', '2027-02-10', '2027-01-10'], ['konaklama', '2027-06-01', '2028-02-01']].map(([a, b, bilinen]) => O.bitisOner(Y[a], b, null, bilinen)), ['2027-01-31', '2027-01-31', null, null, '2028-12-31'], 'geçerli olduğu bilinen gün, yerleşik kaydın son gününden sonraysa o gün bitiş değildir');
  assert.deepEqual([null, '2028-12-31', '2027-09-30'].map((b) => O.bitisOner(Y['vuk.earsiv'], '2027-07-01', b)), ['2027-12-31', '2027-12-31', '2027-09-30'], 'yerleşik tablonun 2028 kaydından önce biter: gösterilen süre, uygulanan süredir');
});

test('Okunur yazım: tutar, oran, tarife ve çok alanlı değer fark listesinde açık yazılır', () => {
  const m = (a, v) => O.degerMetni(a, Y[a], v); assert.equal(m('vuk.fatura', 15000), '15.000 TL'); assert.equal(m('ucret.net', 36521.1), '36.521,10 TL'); assert.equal(m('stopaj.kira', 17.5), '%17,5'); assert.equal(m('damga.sozlesme', 9.48), 'binde 9,48'); assert.equal(m('kv.ihracatPuan', 5), '5 puan'); assert.equal(m('vuk.usulsuzluk', null), 'tutarı işlenmedi');
  assert.equal(m('gv.tarife', [[0, 15], [240000, 20]]), "240.000 TL'ye kadar %15; üzeri %20"); assert.equal(m('dkv', [[17711000, 3], [26567000, 6]]), '17.711.000 TL üzeri binde 3; 26.567.000 TL üzeri binde 6'); assert.equal(m('sov', { bahis: 5, at: 7, diger: 10 }), 'bahis %5; at yarışı %7; diğer %10');
});

/* ---------- Tabloyu okuyan hesaplar ---------- */
test('Onaylanan değer hesaplara ulaşır: bordro, fatura stopajı, kıdem damgası ve had özeti yeni değeri kullanır; 2026 hesabı aynen durur', () => {
  const metin = dosya([...ucret(45000, '2027-01-01', { bitis: '2027-12-31' }), K('stopaj.kira', 18, '2027-02-01'), K('damga.ucret', 8, '2027-01-01'), K('turizm', { konaklama: 8, yeme: 8, deniz: 8, acente: 0.8 }, '2027-01-01')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => metin } }); const oku = (js) => duzle(h.run(js));
  assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); assert.deepEqual(oku('[FINANS.yilOran(2026).damga, FINANS.yilOran(2027).damga, TR_MUHASEBE_2026.hadDegeri("ucret.brut", "2027-01-01")]'), [0.00759, 0.008, 45000]);
  const kira = (tarih, oran, tutar) => oku(`(() => { const r = FATURA.isle(FATURA.coz({ kayitTuru: 'kira', tarih: ${JSON.stringify(tarih)}, brut: '50.000,00', stopaj: { oran: ${JSON.stringify(oran)}, tutar: ${JSON.stringify(tutar)} }, odenecek: ${JSON.stringify(oran === '18' ? '41.000,00' : '40.000,00')} })); return JSON.stringify(r); })()`);
  const yeni = kira('15.03.2027', '18', '9.000,00'); assert.match(yeni, /brüt kiradan %18 stopaj/); assert.doesNotMatch(yeni, /%18 tanınmadı/); const eski = kira('15.01.2027', '20', '10.000,00'); assert.match(eski, /brüt kiradan %20 stopaj/);
  const damga = (yil) => { const l = oku(`FINANS.calistir('kidem', { giris: '2022-03-01', cikis: '${yil}-04-15', giydirilmis: '60.000', tavan: '60.000' }).tablolar[0].satirlar`); const v = (ad) => l.find((x) => x[0] === ad)[1].v; return ['Kıdem', 'İhbar'].map((a) => Math.round(v(`${a} damga vergisi`) / v(`${a} tazminatı (brüt)`) * 1e5)); }; assert.deepEqual([damga(2026), damga(2027)], [[759, 759], [800, 800]], 'kıdem ve ihbar damgası çıkış yılının oranıyladır');
  const turizm = (yil) => { const b = oku(`BEYANNAME.hazirla(null, { ay: 3, yil: ${yil} }, { 'turizm.matrah': '1.000.000', 'turizm.tesis': 'acente', 'turizm.tesvik': 'hayir' }, ['turizm']).beyan.find((x) => x.id === 'turizm')`); return [b.sonuc.v, (JSON.stringify(b).match(/\((?:on )?binde [\d,]+\)/g) || []).join()]; }; assert.deepEqual([turizm(2026), turizm(2027)], [[750, '(binde 7,5),(binde 7,5),(binde 7,5),(on binde 7,5)'], [800, '(binde 8),(binde 8),(binde 8),(on binde 8)']]);
  const y = sayfaAc(); assert.equal(y.run('FINANS.yilOran(2027).damga'), 0.00759, 'dosya yoksa sayfa yerleşik tabloyla çalışır'); assert.equal(y.run('TR_MUHASEBE_2026.HAD_ONAYLI.var'), false);
});

test('Koda gömülü oran kalmadı: sözleşme stopajı, hakediş stopajı, sektör şablonları, tarife formülü ve beyanname etiketleri onaylanan değeri kullanır', () => {
  const tarife = (a) => K(a, O.ornek(Y[a], '2027-01-01').map((x, i) => (i === 1 ? [x[0], 17.5] : x)), '2027-01-01', { bitis: '2027-12-31' });
  const metin = dosya([K('stopaj.kira', 17.5, '2027-02-01'), K('stopaj.smk', 15, '2027-02-01'), K('stopaj.yillaraSari', 7, '2027-02-01'), K('bsmv', 6, '2027-02-01'), K('konaklama', 1.5, '2027-02-01', { bitis: '2027-12-31' }), K('kv.tamamlayici', 20, '2027-01-01'), K('dkv', [[22000000, 4], [33000000, 8], [44000000, 12]], '2027-01-01', { bitis: '2027-12-31' }), tarife('gv.tarife'), tarife('gv.tarifeUcret')]);
  const ac = (m, an = Date.UTC(2027, 2, 10, 9)) => { const h = sayfaAc({ an, kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); return (js) => duzle(h.run(js)); }; const oku = ac(metin); const yerlesik = ac(null);
  const kesinti = (f, tarih, ek) => { const x = f(`SOZLESME.kesinti({ ...SOZLESME.BOS(), bedel: 10000, tarih: '${tarih}', ${ek} })[0]`); return [x.ad, x.tutar]; }; const KIRA = "tur: 'kira', karsi: 'gercek'"; const SMM = "tur: 'hizmet', karsi: 'smm'";
  assert.deepEqual([kesinti(oku, '2027-01-15', KIRA), kesinti(oku, '2027-03-01', KIRA), kesinti(oku, '2027-03-01', SMM)], [['Kira stopajı %20', 2000], ['Kira stopajı %17,5', 1750], ['Serbest meslek stopajı %15', 1500]]); assert.deepEqual([kesinti(yerlesik, '2027-03-01', KIRA), kesinti(yerlesik, '2024-03-01', KIRA), kesinti(yerlesik, '2027-03-01', SMM)], [['Kira stopajı %20', 2000], ['Kira stopajı %20', 2000], ['Serbest meslek stopajı %20', 2000]], 'tabloda olmayan eski tarihte de %20');
  const yedi = (f, tarih) => /%7 tanınmadı/.test(JSON.stringify(f(`FATURA.isle(FATURA.coz({ kayitTuru: 'kira', tarih: '${tarih}', brut: '50.000,00', stopaj: { oran: '7', tutar: '3.500,00' }, odenecek: '46.500,00' }))`))); assert.deepEqual([yedi(oku, '15.01.2027'), yedi(oku, '15.03.2027'), yedi(yerlesik, '15.03.2027')], [true, false, true], 'hakediş stopajının yeni oranı faturada tanınır');
  const alan = (f, ad) => [...new Set(f(`SEKTOR.SEKTORLER.flatMap((s) => s.senaryolar).flatMap((n) => n.alanlar).filter((a) => a[1] === '${ad}').map((a) => a[2])`))]; const SEKTOR = ['Stopaj (%)', 'Konaklama vergisi (%)', 'BSMV (%)']; assert.deepEqual(SEKTOR.map((a) => alan(oku, a)), [[7, 4], [1.5], [6]], '4: müstahsil stopajı, had tablosunda yoktur'); for (const f of [yerlesik, ac(metin, Date.UTC(2027, 0, 20, 9))]) assert.deepEqual(SEKTOR.map((a) => alan(f, a)), [[5, 4], [1], [5]], 'şablon, bugünün değeriyle açılır');
  const formul = (f) => f("FINANS.calistir('kidem', { giris: '2022-03-01', cikis: '2027-04-15', giydirilmis: '60.000', tavan: '60.000' }).tablolar[0].satirlar").find((x) => x[0] === 'İhbar gelir vergisi')[1].f; assert.match(formul(oku), /\*0\.025[\s\S]*\*0\.095/, 'dilimler arasındaki yarım puanlık fark Excel formülünde yuvarlanmaz'); assert.doesNotMatch(formul(oku), /\*0\.03[^\d]|\*0\.1[^\d]/);
  const yazi = (f) => { const m = JSON.stringify(f("BEYANNAME.hazirla(null, { ay: 12, yil: 2027 }, {}, ['yatkv', 'dkv', 'muhsgk']).beyan")); return [/asgari oran \(%(\d+)\)/, /Konutun toplam vergisi \(binde ([\d, /]+)\)/, /Kira stopajı %([\d,]+)/].map((re) => (m.match(re) || [])[1]); }; assert.deepEqual([yazi(oku), yazi(yerlesik)], [['20', '4 / 8 / 12', '17,5'], ['15', '3 / 6 / 10', '20']]);
});

test('Yeni yıl ancak tarife, asgari ücret ve SGK tavanı birlikte işlenince açılır: yıl listesi, açılış yılı ve bordro aynı koşula bakar; eksik olan adıyla söylenir', () => {
  const YIL = { bitis: '2028-12-31' }; const tarife = ['gv.tarife', 'gv.tarifeUcret'].map((a) => K(a, O.ornek(Y[a], '2027-01-01'), '2028-01-01', YIL)); const ac = (l) => { const m = dosya(l); const h = sayfaAc({ an: Date.UTC(2028, 1, 1, 9), kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); return (js) => duzle(h.run(js)); };
  const durum = (f) => [f("FINANS.aktifYil('2028-02-01')"), f("FINANS.SABLONLAR.find((s) => s.id === 'bordro').alanlar.find((a) => a.k === 'yil').secenek.map((x) => x[0]).join()"), f("(() => { try { return FINANS.calistir('bordro', { yil: '2028', brut: '60.000' }).ozet[0].ad; } catch (e) { return e.message; } })()"), f("HIZLI.hesapla({ tur: 'brutnet', tutar: 65000 }, { bugun: '2028-02-01' }).notlar.filter((x) => /^UYARI/.test(x)).join()")];
  assert.deepEqual(durum(ac(tarife)), [2027, '2026,2027', '2028 asgari ücret ya da SGK tavanı uygulamaya henüz işlenmedi: bordro hesaplanmadı, önceki yılın tutarı kullanılmadı.', 'UYARI: 2028 asgari ücreti ya da SGK tavanı uygulamaya henüz işlenmedi; 2027 parametreleri kullanıldı.']);
  assert.deepEqual(durum(ac(ucret(50000, '2028-01-01', YIL))).slice(0, 2).concat(durum(ac(ucret(50000, '2028-01-01', YIL)))[3]), [2027, '2026,2027', 'UYARI: 2028 ücret tarifesi uygulamaya henüz işlenmedi; 2027 parametreleri kullanıldı.']); assert.deepEqual(durum(ac([...tarife, ...ucret(50000, '2028-01-01', YIL)])), [2028, '2026,2027,2028', 'Ocak net', '']);
});

test('Amortisman yılı binek sınırına bakar: ücret tutarları işlenmemiş yıl seçilebilir ve form onunla açılır; gelecek yılla açılmaz', () => {
  const YIL = { bitis: '2028-12-31' }; const form = (l, an, id) => { const m = dosya(l); const h = sayfaAc({ an, kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); const s = h.el('studyoSablon'); s.value = id; s.ates('change', { bubbles: true }); const y = h.el('studyoSablonForm').querySelectorAll('select').find((x) => x.children.some((o) => o.value === '2026')); return [y.value, y.children.map((o) => o.value).join()]; };
  const OCAK27 = Date.UTC(2027, 11, 20, 9); const SUBAT28 = Date.UTC(2028, 1, 1, 9); for (const a of ['binek.amortisman', 'binek.amortismanVergili']) { const l = [K(a, a === 'binek.amortisman' ? 2100000 : 4000000, '2028-01-01', YIL)]; assert.deepEqual([form(l, SUBAT28, 'amortisman'), form(l, OCAK27, 'amortisman'), form(l, SUBAT28, 'bordro')], [['2028', '2026,2027,2028'], ['2027', '2026,2027,2028'], ['2027', '2026,2027']], a); }
  const ucretli = [...['gv.tarife', 'gv.tarifeUcret'].map((a) => K(a, O.ornek(Y[a], '2027-01-01'), '2028-01-01', YIL)), ...ucret(50000, '2028-01-01', YIL)]; assert.deepEqual([form([], SUBAT28, 'amortisman'), form(ucretli, SUBAT28, 'amortisman')], [['2027', '2026,2027'], ['2028', '2026,2027,2028']], 'binek sınırı işlenmemiş ama yılı açık: yıl yine seçilir');
});

test('Şablon varsayılanı ve fiş notu tablodan, bugünün tarihiyle yazılır: BSMV, konaklama oranının son günü, tevkifatın alt sınırı', () => {
  const ac = (l, an) => { const m = dosya(l); const h = sayfaAc({ an, kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); return (js) => duzle(h.run(js)); }; const bsmv = (an) => ac([K('bsmv', 6.5, '2027-02-01')], an)("FINANS.SABLONLAR[0].alanlar.find((a) => a.k === 'bsmv').v"); assert.deepEqual([bsmv(Date.UTC(2027, 0, 31, 20, 59)), bsmv(Date.UTC(2027, 0, 31, 21))], ['5', '6,5'], 'gün Türkiye saatiyle döner');
  const not = (l, an) => { const f = ac(l, an); const kon = (s) => f(`SEKTOR.uret('turizm', '${s}').satirlar.map((x) => x.not).find((x) => /^6802/.test(x))`); assert.equal(kon('erken'), kon('konaklama'), 'aynı vergiyi yazan iki şablon aynı notu taşır'); return [kon('konaklama'), f("SEKTOR.uret('lojistik', 'yurtici').satirlar.map((x) => x.not).find((x) => /karayolu/.test(x))")]; }; const KON = (x) => `6802 md. 34; ${x}KDV matrahına girmez`; const LOJ = (x) => `KDVGUT I/C-2.1.3.2.11; karayolu yük taşıma${x}`;
  assert.deepEqual([not([], Date.UTC(2026, 11, 27, 9)), not([], Date.UTC(2027, 1, 1, 9)), not([], Date.UTC(2028, 1, 1, 9))], [[KON('tablodaki %1 oranının son günü 31.12.2027; '), LOJ(', KDV dahil 12.000 TL üstü (2026)')], [KON('tablodaki %1 oranının son günü 31.12.2027; '), LOJ(', KDV dahil 15.000 TL üstü (2027)')], [KON('oran tabloda yok, kontrol et; '), LOJ('')]]);
  const yeni = (bitis) => not([K('konaklama', 1.5, '2028-01-01', { bitis }), ...['kdv.tevkifatAlt', 'vuk.fatura'].map((a) => K(a, 20000, '2028-01-01', { bitis: '2028-12-31' }))], Date.UTC(2028, 1, 1, 9)); assert.deepEqual([yeni(null), yeni('2028-06-30')], [[KON(''), LOJ(', KDV dahil 20.000 TL üstü (2028)')], [KON('tablodaki %1,5 oranının son günü 30.06.2028; '), LOJ(', KDV dahil 20.000 TL üstü (2028)')]]);
});

test('Süre uzatması ayrı kayıt olarak onaylanır: fiş notu oranın gerçek son gününü yazar; değer değişiyorsa ya da arada boş gün varsa önceki gün yazılır', () => {
  const son = (an, ...l) => { const m = dosya(l.map(([deger, b, bitis]) => K('konaklama', deger, b, { bitis }))); const h = sayfaAc({ an, kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); return ['konaklama', 'erken'].map((s) => h.run(`SEKTOR.uret('turizm', '${s}').satirlar.map((x) => x.not).find((x) => /^6802/.test(x))`).match(/tablodaki (%[\d,]+) oranının son günü ([\d.]+)/).slice(1).join(' ')); }; const iki = (x) => [x, x]; const SUBAT27 = Date.UTC(2027, 1, 1, 9); const SUBAT28 = Date.UTC(2028, 1, 1, 9);
  assert.deepEqual([son(SUBAT27), son(SUBAT27, [1, '2028-01-01', '2028-06-30']), son(SUBAT27, [2, '2028-01-01', '2028-06-30'])], [iki('%1 31.12.2027'), iki('%1 30.06.2028'), iki('%1 31.12.2027')], 'yerleşik kaydın uzatması da sayılır');
  assert.deepEqual([son(SUBAT28, [1.5, '2028-01-01', '2028-06-30'], [1.5, '2028-07-01', '2028-12-31']), son(SUBAT28, [1.5, '2028-01-01', '2028-03-31'], [1.5, '2028-07-01', '2028-12-31'])], [iki('%1,5 31.12.2028'), iki('%1,5 31.03.2028')]);
});

test('Amortismanda eksik olan sınırın kendisi söylenir: öbür binek sınırının onaylı kaydı dayanak gösterilmez', () => {
  const dene = (onayli, binek) => { const m = dosya([K(onayli, onayli === 'binek.amortisman' ? 2100000 : 4000000, '2028-01-01', { bitis: '2028-12-31' })]); const h = sayfaAc({ an: Date.UTC(2028, 1, 1, 9), kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), ''); return h.run(`(() => { try { return FINANS.calistir('amortisman', { bedel: '5.000.000', omur: '5', ay: '1', yil: '2028', binek: '${binek}', yontem: 'normal' }).ozet.length > 0; } catch (e) { return e.message; } })()`); };
  const YOK = '2028 binek araç amortisman sınırı uygulamada yok (tablo 2028 yılını henüz içermiyor). KKEG hesaplanmadı; önceki yılın sınırı ya da tahmin kullanılmadı.'; assert.deepEqual([['binek.amortisman', 'vergisiz'], ['binek.amortisman', 'vergili'], ['binek.amortismanVergili', 'vergisiz'], ['binek.amortismanVergili', 'vergili']].map((x) => dene(...x)), [true, YOK, YOK, true]);
});

test('Serbest meslek makbuzunun dayanağı, belge tarihindeki stopaj oranını yazar', () => {
  const m = dosya([K('stopaj.smk', 17, '2027-02-01')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => m } }); const isle = (tarih, oran, tutar, odenecek) => duzle(h.run(`(() => { const r = FATURA.isle(FATURA.coz(${JSON.stringify({ kayitTuru: 'smm', tarih, brut: '10.000,00', kdv: [{ oran: '20', matrah: '10.000,00', tutar: '2.000,00' }], stopaj: { oran, tutar }, odenecek })})); return [r.tamam, r.dayanak[0]]; })()`)); const D = (o) => `GVK md. 94/2-b: brüt ücretten ${o}stopaj kesilir; 360'a yazılır, izleyen ayın 26'sında MUHSGK ile beyan edilir.`;
  assert.deepEqual([isle('15.03.2027', '17', '1.700,00', '10.300,00'), isle('15.01.2027', '20', '2.000,00', '10.000,00'), isle('', '20', '2.000,00', '10.000,00')[1]], [[true, D('%17 ')], [true, D('%20 ')], D('')], 'tarihi bilinmeyen belgeye oran yazılmaz');
});

test('Fatura: küsuratlı oran virgülle yazılır; tarihi okunamayan belgede yeni oran için "tanınmadı" değil "tarihi gir" denir', () => {
  const m = dosya([K('stopaj.kira', 17.5, '2027-02-01')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => m } }); const isle = (j) => { const r = duzle(h.run(`FATURA.isle(FATURA.coz(${JSON.stringify({ kayitTuru: 'kira', brut: '50.000,00', ...j })}))`)); return [r.tamam, r.hatalar.map((x) => [x.alan, x.mesaj]), r.uyarilar, r.kanit[0]]; }; const st = (tutar) => ({ oran: '17,5', tutar });
  assert.deepEqual(isle({ tarih: '15.03.2027', stopaj: st('8.750,00'), odenecek: '41.250,00' }), [true, [], [], '50.000,00 × %17,5 stopaj = 8.750,00']); assert.deepEqual(isle({ tarih: '', stopaj: st('8.750,00'), odenecek: '41.250,00' }).slice(0, 2), [false, [['tarih', 'Belge tarihi okunamadı: %17,5 stopaj oranı tarihe göre sınanır. Tarihi gir, sonra yeniden hesapla.']]]);
  assert.deepEqual(isle({ tarih: '15.01.2027', stopaj: st('8.750,00'), odenecek: '41.250,00' })[1], [['stopaj', 'Stopaj oranı %17,5 tanınmadı.']]); assert.deepEqual(isle({ tarih: '15.03.2027', stopaj: st('8.000,00'), odenecek: '42.000,00' })[1], [['stopaj', 'Stopaj: belgede 8.000,00 TL, 50.000,00 × %17,5 = 8.750,00 TL (fark 750,00 TL).']]); assert.deepEqual(isle({ tarih: '15.03.2027', odenecek: '50.000,00' })[2], ['Belgede stopaj görünmüyor; ödemeyi yapan GVK md. 94 kapsamındaysa %17,5 kesinti gerekir.']);
  const tutarli = isle({ tarih: '', stopaj: { tutar: '8.750,00' }, odenecek: '41.250,00' }); assert.deepEqual([tutarli[0], tutarli[1].map((x) => x[0]), tutarli[1][1][1]], [false, ['stopaj', 'tarih'], 'Belge tarihi okunamadı: stopaj oranı tarihe göre sınanır. Tarihi gir, sonra yeniden hesapla.'], 'oran yazmıyorsa da tarih istenir'); assert.deepEqual(isle({ tarih: '15.03.2027', stopaj: { tutar: '9.100,00' }, odenecek: '40.900,00' })[1].map((x) => x[0]), ['stopaj'], 'tarih okunduysa istenmez');
  const yazi = duzle(h.run("(() => { const r = FATURA.isle(FATURA.coz({ kayitTuru: 'kira', tarih: '', brut: '50.000,00', odenecek: '50.000,00' })); return [...r.uyarilar, ...r.dayanak]; })()")).join(' '); assert.match(yazi, /kapsamındaysa kesinti gerekir\..*brüt kiradan stopaj kesilir/); assert.doesNotMatch(yazi, /%/, 'tarihi bilinmeyen belgeye oran yazılmaz');
  assert.doesNotMatch(src('renderer/fatura.js'), /%\$\{stoO\}/, 'oran ham sayı olarak yazılmaz');
});

test('Oran ay ortasında değişirse aylık beyanname ay sonundaki oranla hesaplar ve önceki günler için uyarır; ayın ilk günü başlayan oranda uyarı yoktur', () => {
  const metin = dosya([K('stopaj.kira', 15, '2027-07-15'), K('stopaj.smk', 17, '2027-07-01'), K('bsmv', 6, '2027-07-10', { bitis: '2027-07-20' }), K('turizm', { konaklama: 8, yeme: 8, deniz: 8, acente: 0.8 }, '2027-07-15')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => metin } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), '');
  const b = (id, ay) => duzle(h.run(`BEYANNAME.hazirla(null, { ay: ${ay}, yil: 2027 }, { 'muhsgk.calisan': '0', 'muhsgk.kira': '10.000', 'muhsgk.smk': '10.000', 'muhsgk.digerM': '0', 'muhsgk.digerS': '0' }, ['${id}']).beyan.find((x) => x.id === '${id}')`)); const uyari = (id, ay) => b(id, ay).uyarilar.filter((x) => /ay içinde değişti/.test(x)); const SON = ' Bu beyanname ayın tamamına ay sonundaki oranı uygular; önceki günlere düşen matrahı eski oranla ayrı hesapla.';
  assert.deepEqual([6, 7, 8].map((ay) => uyari('muhsgk', ay)), [[], [`Kira stopajı ay içinde değişti (%20, 15.07.2027 gününden itibaren %15).${SON}`], []]); const S = (ay) => ['kiraS', 'smkS'].map((k) => b('muhsgk', ay).satirlar.find((x) => x.k === k).v); assert.deepEqual([S(6), S(7)], [[2000, 2000], [1500, 1700]]);
  assert.deepEqual(uyari('bsmv', 7), [`BSMV, genel oran ay içinde değişti (%5, 10.07.2027 gününden itibaren %6, 21.07.2027 gününden itibaren %5).${SON}`]); assert.deepEqual(uyari('turizm', 7), [`Turizm payı ay içinde değişti (15.07.2027).${SON}`]); assert.deepEqual(uyari('konaklama', 7), [], 'değişmeyen oranın beyannamesi uyarmaz');
  const bos = sayfaAc(); assert.deepEqual(duzle(bos.run("Array.from({ length: 12 }, (_, i) => BEYANNAME.hazirla(null, { ay: i + 1, yil: 2027 }, {}, Object.keys(BEYANNAME.MOTOR)).beyan.flatMap((x) => x.uyarilar)).flat().filter((x) => /ay içinde değişti/.test(x))")), [], 'onaylı değer yokken hiçbir ayda uyarı çıkmaz');
});

test('Ay içinde değişen oran: türe göre değişen oranda yalnız seçilen türe bakılır; üç aylık turizm payı bütün döneme bakar; KDV-4 uyarısı kullanıcının yazdığı oranı söyler', () => {
  const m = dosya([K('etv', { sanayi: 2, diger: 5 }, '2027-07-15'), K('sov', { bahis: 5, at: 8, diger: 10 }, '2027-07-10'), K('sov', { bahis: 6, at: 8, diger: 10 }, '2027-07-20'), K('turizm', { konaklama: 8, yeme: 7.5, deniz: 7.5, acente: 0.75 }, '2027-07-15'), K('kdv.hasilat', 2, '2027-07-15')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => m } }); assert.equal(h.run('TR_MUHASEBE_2026.HAD_ONAYLI.hata'), '');
  const u = (id, ay, tur, kisi = 'kurum', s = h) => duzle(s.run(`BEYANNAME.hazirla(null, { ay: ${ay}, yil: 2027, tur: '${kisi}' }, ${JSON.stringify(tur || {})}, ['${id}']).beyan.find((x) => x.id === '${id}').uyarilar`)).filter((x) => /içinde değişti/.test(x)).join(' | '); const AY = ' Bu beyanname ayın tamamına ay sonundaki oranı uygular; önceki günlere düşen matrahı eski oranla ayrı hesapla.'; const DONEM = ' Bu beyanname dönemin tamamına dönem sonundaki oranı uygular; önceki günlere düşen matrahı eski oranla ayrı hesapla.';
  assert.deepEqual([u('etv', 7), u('etv', 7, { 'etv.tur': 'sanayi' }), u('etv', 7, { 'etv.tur': 'diger' })], [`Elektrik ve havagazı tüketim vergisi ay içinde değişti (15.07.2027).${AY}`, `Elektrik ve havagazı tüketim vergisi ay içinde değişti (%1, 15.07.2027 gününden itibaren %2).${AY}`, '']);
  assert.deepEqual(['bahis', 'at', 'diger'].map((x) => u('sov', 7, { 'sov.tur': x })), [`Şans oyunları vergisi ay içinde değişti (%5, 20.07.2027 gününden itibaren %6).${AY}`, `Şans oyunları vergisi ay içinde değişti (%7, 10.07.2027 gününden itibaren %8).${AY}`, ''], 'yalnız o türün oranının değiştiği gün yazılır');
  const kon = { 'turizm.tesis': 'konaklama' }; assert.deepEqual([u('turizm', 9, kon, 'sahis'), u('turizm', 9, { 'turizm.tesis': 'yeme' }, 'sahis'), u('turizm', 9, kon), u('turizm', 7, kon), u('turizm', 12, kon, 'sahis')], [`Turizm payı üç aylık dönem içinde değişti (binde 7,5, 15.07.2027 gününden itibaren binde 8).${DONEM}`, '', '', `Turizm payı ay içinde değişti (binde 7,5, 15.07.2027 gününden itibaren binde 8).${AY}`, '']);
  const haz = dosya([K('turizm', { konaklama: 8, yeme: 7.5, deniz: 7.5, acente: 0.75 }, '2027-06-15')]); const h2 = sayfaAc({ kopru: { mevzuatOverrideSync: () => haz } }); assert.deepEqual([4, 5, 6, 7, 8].map((ay) => /^Turizm payı üç aylık dönem içinde değişti/.test(u('turizm', ay, kon, 'sahis', h2))), [false, false, true, false, false], 'önceki üç aylık dönemdeki değişiklik sonraki döneme yazılmaz');
  assert.deepEqual([u('kdv4', 7), u('kdv4', 8)], ['Hasılat esaslı KDV, şehir içi yolcu taşıma ay içinde değişti (%1,5, 15.07.2027 gününden itibaren %2). Bu beyanname ayın tamamına senin yazdığın oranı uygular; iki orana düşen hasılatı ayrı hesapla.', '']);
});

test('Münferit damga: kâğıt türünün yanındaki oran, seçilen dönemin değil kâğıdın tarihindeki orandır; tarih yokken oran yazmaz', () => {
  const m = dosya([K('damga.sozlesme', 10, '2027-07-01'), K('damga.kira', 2, '2027-07-01')]); const h = sayfaAc({ kopru: { mevzuatOverrideSync: () => m } }); const b = (ay, g) => duzle(h.run(`BEYANNAME.hazirla(null, { ay: ${ay}, yil: 2027 }, ${JSON.stringify(g)}, ['damgaM']).beyan.find((x) => x.id === 'damgaM')`)); const ad = (ay, t) => b(ay, t ? { 'damgaM.tarih': t } : {}).alanlar.find((a) => a.k === 'damgaM.tur').secenek.map((x) => x[1]);
  assert.deepEqual([ad(7, '30.06.2027'), ad(1, '01.07.2027'), ad(7, '')], [['Sözleşme / taahhütname (binde 9,48)', 'Kira sözleşmesi (binde 1,89)'], ['Sözleşme / taahhütname (binde 10)', 'Kira sözleşmesi (binde 2)'], ['Sözleşme / taahhütname', 'Kira sözleşmesi']]);
});

test('Kurulum: modül tablodan önce yüklenir, telefonda da vardır; test zincire bağlıdır; modül ağ, disk ve DOM kullanmaz', () => {
  const html = src('index.html'); const yer = (f) => html.indexOf(`<script src="renderer/${f}"`); assert.ok(yer('mevzuat_override.js') > 0 && yer('mevzuat_override.js') < yer('tr_muhasebe_2026.js')); assert.ok(yer('guncelleme.js') > yer('mevzuat.js') && yer('mevzuat.js') > yer('ozellikler.js'));
  const p = JSON.parse(src('package.json')); assert.match(p.scripts.posttest, /node test\/mevzuat_override\.test\.js && node test\/guncelleme\.test\.js/); for (const f of ['main/**/*.js', 'renderer/**/*.js']) assert.ok(p.build.files.includes(f), f);
  assert.doesNotMatch(src('renderer/mevzuat_override.js'), /\brequire\(|\bfetch\(|localStorage|\bdocument\b|\beval\b|new Function|Date\.now/);
});
