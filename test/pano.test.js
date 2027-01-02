'use strict';
// Çoklu mükellef panosu (renderer/mukellef.js): hesap, şema, yedek, senkron ve ekran
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const K = require('../renderer/mukellef.js'); const T = require('../renderer/vergi_takvimi.js'); const V = require('../renderer/veri.js'); const Y = require('../renderer/yedek.js'); const L = require('../renderer/silme.js'); const S = require('../renderer/senkron.js'); const XY = require('../renderer/xlsx_yaz.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const an = Date.parse('2026-12-29T09:00:00+03:00');
const alan = (k, ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select, textarea'); const yaz = (e, v) => { e.value = v; e.ates('change'); };
const KAYA = { id: 'm1', ad: 'Kaya Tekstil A.Ş.', tur: 'kurum', berat: 'ay', bas: '2026-11-01' }; const DEMIR = { id: 'm2', ad: 'Demir Büfe', tur: 'sahis', berat: 'yok', yuk: ['kdv1', 'muhsgk'], bas: '2026-11-01' };

/* ================= 1) Mükellef panosu ================= */
test('Mükellef kaydı: ad zorunlu ve tekil, VKN biçimi, yükümlülük listesi; takip başlangıcı yeni kayıtta bugündür ve düzenlemede korunur', () => {
  let l = K.kaydet([], { id: 'm1', ad: '  Kaya   Tekstil ' }, an); assert.deepEqual([l[0].ad, l[0].tur, l[0].berat, l[0].bas, l[0].yuk], ['Kaya Tekstil', 'kurum', 'ay', '2026-12-29', Object.keys(K.YUK)]);
  assert.throws(() => K.kaydet(l, { id: 'm2', ad: 'KAYA TEKSTİL' }, an), /zaten var/); assert.throws(() => K.temiz({ ad: '' }), /adını/); assert.throws(() => K.temiz({ ad: '__proto__' }), /adını/); assert.throws(() => K.temiz({ ad: 'A', vkn: '123' }), /VKN 10, TCKN 11/); assert.throws(() => K.kaydet([], { ad: 'A' }, an), /kimliği/);
  l = K.kaydet(l, { id: 'm1', ad: 'Kaya Tekstil A.Ş.', vkn: '1234567890', yuk: ['kdv1', 'kdv1', 'uydurma', 'muhsgk'] }, an + 9 * 86400000); assert.deepEqual([l.length, l[0].bas, l[0].yuk, l[0].vkn], [1, '2026-12-29', ['kdv1', 'muhsgk'], '1234567890'], 'düzenleme takip başlangıcını değiştirmez');
  let cok = []; for (let i = 0; i < K.EN_COK; i++) cok = K.kaydet(cok, { id: `m${i}`, ad: `Şirket ${i}` }, an); assert.throws(() => K.kaydet(cok, { id: 'x', ad: 'Fazla' }, an), /En çok 200/);
});

test('Kalemler: son günler vergi takvimi motorundan gelir; yükümlülük, berat ve takip başlangıcı süzer; yeni mükellefte geçmiş dönem gecikmiş görünmez', () => {
  const tum = T.tumu(an, { mukellef: 'kurum', berat: 'ay' }, {}); const k = K.kalemler(KAYA, {}, an, {});
  assert.ok(k.length >= 8); k.forEach((x) => { const t = tum.find((y) => y.id === x.id); assert.ok(t && t.son === x.son && t.kalan === x.kalan, x.id); assert.ok(x.son >= '2026-11-01' && x.kalan >= -K.GERI && x.kalan <= K.ILERI); });
  assert.deepEqual(k.filter((x) => x.gecikti).map((x) => x.id), ['berat:2026-07', 'gecici:2026-3', 'kdv2:2026-10', 'muhsgk:2026-10', 'kdv1:2026-10', 'berat:2026-08', 'kdv2:2026-11', 'kdv1:2026-11', 'muhsgk:2026-11']);
  const d = K.kalemler(DEMIR, {}, an, {}); assert.ok(d.every((x) => ['kdv1', 'muhsgk'].includes(x.tur)), 'yalnız seçili yükümlülükler; berat yok'); assert.ok(d.length < k.length);
  const yeni = K.kalemler({ ...KAYA, bas: '2026-12-29' }, {}, an, {}); assert.equal(yeni.filter((x) => x.gecikti).length, 0); assert.ok(yeni.every((x) => x.son >= '2026-12-29'));
  // Kayıtlı süre uzatımı panoya da yansır; şahıs işletmesinde yıllık beyan gelir vergisidir
  const uz = K.kalemler(KAYA, {}, an, { 'kdv1:2026-11': { tarih: '2026-12-31', not: 'Sirküler', ts: 1 } }).find((x) => x.id === 'kdv1:2026-11'); assert.equal(uz.son, '2026-12-31'); assert.ok(uz.acil && !uz.gecikti);
  const mart = Date.parse('2027-03-10T09:00:00+03:00'); assert.ok(K.kalemler({ ...DEMIR, yuk: ['yillik'], bas: '2027-01-01' }, {}, mart, {}).some((x) => x.tur === 'gelir')); assert.ok(K.kalemler({ ...KAYA, yuk: ['yillik'], berat: 'yok', bas: '2027-01-01' }, {}, Date.parse('2027-04-10T09:00:00+03:00'), {}).some((x) => x.tur === 'kurumlar'));
});

test('Durum: Bekliyor → Hazır → Verildi → Ödendi; verilen kalem gecikmiş sayılmaz, 10 gün sonra listeden düşer; geri alma zamanıyla yazılır', () => {
  assert.deepEqual(['bekliyor', 'hazir', 'verildi', 'odendi'].map(K.sonraki), ['hazir', 'verildi', 'odendi', 'bekliyor']); let d = K.durumKoy({}, 'm1', 'kdv1:2026-11', 'verildi', 5); assert.deepEqual(d, { 'm1|kdv1:2026-11': { d: 'verildi', ts: 5 } });
  let k = K.kalemler(KAYA, d, an, {}).find((x) => x.id === 'kdv1:2026-11'); assert.ok(k.bitti && !k.gecikti && K.kalanMetin(k) === 'Verildi'); assert.throws(() => K.durumKoy(d, 'm1', 'x', 'uydurma', 1), /geçersiz/);
  d = K.durumKoy(d, 'm1', 'kdv2:2026-10', 'odendi', 6); assert.ok(!K.kalemler(KAYA, d, an, {}).some((x) => x.id === 'kdv2:2026-10'), 'son günü 10 günden eski ve tamamlanmış kalem düşer'); assert.ok(K.kalemler(KAYA, {}, an, {}).some((x) => x.id === 'kdv2:2026-10'));
  d = K.durumKoy(d, 'm1', 'kdv1:2026-11', 'bekliyor', 9); assert.deepEqual(d['m1|kdv1:2026-11'], { d: 'bekliyor', ts: 9 }, 'geri alma iz bırakır: senkronda eski "verildi" geri gelmez'); assert.equal(K.durumOku(d, 'm1', 'kdv1:2026-11'), 'bekliyor'); assert.equal(K.durumOku({ 'm1|a': { d: 'bozuk' } }, 'm1', 'a'), 'bekliyor');
  assert.deepEqual(Object.keys(K.buda({ 'm1|a:1': { d: 'hazir', ts: 1 }, 'm9|a:1': { d: 'hazir', ts: 1 } }, [KAYA])), ['m1|a:1'], 'silinen mükellefin durumları gider');
  let cok = {}; for (let i = 0; i < 6005; i++) cok[`m1|k:${i}`] = { d: 'hazir', ts: i }; cok = K.durumKoy(cok, 'm1', 'yeni:1', 'hazir', 99999); assert.equal(Object.keys(cok).length, 6000); assert.ok(cok['m1|yeni:1'] && !cok['m1|k:0']);
});

test('Pano: gecikmişi olan, sonra acili olan, sonra son günü en yakın mükellef başta; özet sayıları ve süzgeçler tutar; Excel iki sayfadır', async () => {
  const cuma = Date.parse('2026-12-24T09:00:00+03:00'); const temizM = { id: 'm3', ad: 'Temiz Ltd', tur: 'kurum', berat: 'yok', yuk: ['kdv1'], bas: '2026-12-01' }; const acilM = { id: 'm4', ad: 'Acil Ltd', tur: 'kurum', berat: 'yok', yuk: ['kdv2'], bas: '2026-12-01' };
  const p = K.pano([temizM, acilM, KAYA], {}, cuma, {}); assert.deepEqual(p.mukellefler.map((x) => x.m.id), ['m1', 'm4', 'm3']); assert.equal(p.mukellefler[1].say.acil, 1, 'KDV-2 25 Aralık: yarın'); assert.equal(p.mukellefler[2].say.gecikmis, 0);
  assert.equal(p.ozet.mukellef, 3); assert.equal(p.ozet.gecikmis, p.mukellefler[0].say.gecikmis); assert.equal(p.ozet.riskli, 2); assert.equal(p.ozet.bekleyen, p.mukellefler.reduce((t, x) => t + x.kalemler.filter((k) => !k.bitti).length, 0));
  assert.deepEqual(K.suz(p, 'gecikmis').map((x) => x.m.id), ['m1']); assert.deepEqual(K.suz(p, 'acil').map((x) => x.m.id), ['m1', 'm4']); assert.equal(K.suz(p, '').length, 3); assert.ok(p.hafta.every((x) => !x.k.bitti && x.k.kalan <= 7) && p.hafta.length >= 3);
  const hepsi = Object.fromEntries(p.mukellefler[0].kalemler.map((k) => [K.anahtar('m1', k.id), { d: 'verildi', ts: 1 }])); const q = K.pano([KAYA], hepsi, cuma, {}); assert.equal(q.mukellefler[0].ilerleme, 100); assert.equal(q.ozet.gecikmis, 0);
  const b = K.excelBelge(p, cuma); assert.deepEqual(b.sayfalar.map((s) => s.ad), ['Yükümlülükler', 'Özet']); assert.equal(b.sayfalar[0].satirlar.length, p.mukellefler.reduce((t, x) => t + x.kalemler.length, 0)); assert.ok(b.sayfalar[0].satirlar.some((r) => r[7] === 'GECİKTİ'));
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); assert.equal(w.worksheets[1].getRow(2).getCell(1).value, 'Kaya Tekstil A.Ş.');
});

/* ================= 2) Şema, yedek, senkron ================= */
test('Depo şeması, yedek ve senkron: kayıtlar temizlenir, biçim 5 ile taşınır, en yeni kazanır; silinen mükellef öbür cihazdan geri gelmez; eski nakit planı depoda ve yedekte korunur, senkron paketine girmez', () => {
  assert.deepEqual(V.clean('mukellefler', [{ id: 'm1', ad: 'Kaya', yuk: ['kdv1', 'kdv1', 'zz'], vkn: '123', bas: '2026-12-29', ts: 5, fazla: 1 }, { id: 'kötü id', ad: 'X' }, { id: 'm3', ad: 'constructor' }]), [{ id: 'm1', ad: 'Kaya', tur: 'kurum', berat: 'ay', yuk: ['kdv1'], vkn: '', bas: '2026-12-29', not: '', ts: 5 }]);
  assert.deepEqual(V.clean('mukellefDurum', { 'm1|kdv1:2026-11': { d: 'verildi', ts: 5, x: 1 }, 'm1|x': { d: 'yok' }, '__proto__|a:b': { d: 'hazir' }, kötü: { d: 'hazir' } }), { 'm1|kdv1:2026-11': { d: 'verildi', ts: 5 } });
  const np = V.clean('nakitPlan', { genel: { acilis: -5, kalemler: [{ id: 'a', ad: 'K', tutar: 5, tarih: '2027-01-05', tekrar: 'ay', fazla: 1 }, { id: 'b', ad: '', tutar: 5, tarih: 'x' }], vergi: { kdv1: 10, zz: 5 }, gecikme: 15, kesinti: 200 }, constructor: {} }); assert.deepEqual(Object.keys(np), ['genel']); assert.deepEqual([np.genel.acilis, np.genel.kalemler.length, np.genel.vergi, np.genel.gecikme, np.genel.kesinti], [-5, 1, { kdv1: 10 }, 15, 0]); assert.ok(!('fazla' in np.genel.kalemler[0]));
  const A = { mukellefler: [{ ...KAYA, ts: 1 }, { ...DEMIR, ts: 1 }], mukellefDurum: { 'm2|kdv1:2026-11': { d: 'verildi', ts: 2 } }, nakitPlan: { genel: { acilis: 1, kalemler: [{ id: 'k1', ad: 'Kira', yon: 'cikis', tutar: 5, tarih: '2027-01-05', ts: 1 }, { id: 'k2', ad: 'Maaş', yon: 'cikis', tutar: 5, tarih: '2027-01-05', ts: 1 }], ts: 1 } } };
  const yedek = Y.create(A); assert.equal(JSON.parse(yedek).bicim, 5); assert.match(Y.summary(Y.parse(yedek).veri), /2 mükellef · 1 nakit planı/); assert.equal(JSON.parse(Y.create({ mukellefDurum: A.mukellefDurum })).bicim, 1);
  const m = Y.mergeInto({ mukellefDurum: { 'm2|kdv1:2026-11': { d: 'odendi', ts: 20 } }, nakitPlan: { genel: { acilis: 99, kalemler: [{ id: 'k1', ad: 'Kira eski', yon: 'cikis', tutar: 1, tarih: '2027-01-05', ts: 0 }, { id: 'k3', ad: 'Kredi', yon: 'cikis', tutar: 2, tarih: '2027-01-31', ts: 1 }], ts: 50 } } }, Y.parse(yedek).veri);
  assert.deepEqual(m.mukellefDurum, { 'm2|kdv1:2026-11': { d: 'odendi', ts: 20 } }, 'durumda en yeni kalır'); assert.equal(m.nakitPlan.genel.acilis, 99, 'açılış en son değişen plandan'); assert.deepEqual(m.nakitPlan.genel.kalemler.map((x) => x.ad).sort(), ['Kira', 'Kredi', 'Maaş']);
  // Silme izi: A'da m2 silinir; B'de hâlâ durur; birleştirince geri gelmez ve durumu da düşer
  let iz = L.izle(A, { mukellefler: [A.mukellefler[0]], nakitPlan: { genel: { ...A.nakitPlan.genel, kalemler: [A.nakitPlan.genel.kalemler[0]] } } }, 1000); assert.deepEqual(Object.keys(iz).sort(), ['m:m2', 'n:genel|k2']);
  const A2 = { ...A, mukellefler: [A.mukellefler[0]], mukellefDurum: {}, nakitPlan: { genel: { ...A.nakitPlan.genel, kalemler: [A.nakitPlan.genel.kalemler[0]] } }, silinenler: iz }; const paket = S.icerikOku(S.icerik(A2, Object.keys(S.KAPSAM), { now: new Date(2000) })); assert.deepEqual(paket.bolumler, ['pano']);
  const y = S.yama(A, paket, 'birlestir', 3000); assert.deepEqual([y.mukellefler.map((x) => x.id), Object.keys(y.mukellefDurum)], [['m1'], []]); assert.deepEqual(S.KAPSAM.pano[1], ['mukellefler', 'mukellefDurum']); assert.ok(!Object.values(S.KAPSAM).some(([, l]) => l.some((x) => ['basvurular', 'teklifler', 'nakitPlan'].includes(x))), 'kaldırılan bölümlerin kayıtları pakete girmez');
  assert.deepEqual(V.clean('silinenler', { 'm:m2': { ts: 5 }, 't:t1': { ts: 6 }, 'n:genel|k2': { ts: 7 }, 'z:x': { ts: 8 } }), { 'n:genel|k2': { ts: 7 }, 't:t1': { ts: 6 }, 'm:m2': { ts: 5 } });
});

/* ================= 3) Ekran ================= */
test('Mükellef ekranı: eklenir, durum düğmesi ilerletir ve depoya yazılır, Excel iner; silinince durumları ve izi gider (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); assert.ok(h.run("MODUL.ac('mevzuat','mukellef')")); const k = h.el('bolum_mukellef'); assert.ok(k.textContent.includes('Henüz mükellef yok')); h.dugme(k, 'Yeni Mükellef').click();
    yaz(alan(k, 'Ad / unvan'), 'Kaya Tekstil A.Ş.'); yaz(alan(k, 'Takip başlangıcı'), '2026-12-01'); h.dugme(k, 'Mükellefi Kaydet').click(); assert.match(h.toast(), /Mükellef kaydedildi/); assert.equal(h.db.mukellefler.length, 1); assert.equal(h.db.mukellefler[0].bas, '2026-12-01');
    assert.ok(k.textContent.includes('Kaya Tekstil A.Ş.') && k.textContent.includes('gecikmiş'), k.textContent.slice(0, 300)); const durum = () => k.querySelectorAll('button').filter((b) => b.classList.contains('ms-durum'));
    assert.equal(durum()[0].textContent, 'Bekliyor'); durum()[0].click(); assert.equal(durum()[0].textContent, 'Hazır'); durum()[0].click(); const anahtar = Object.keys(h.db.mukellefDurum)[0]; assert.equal(h.db.mukellefDurum[anahtar].d, 'verildi'); assert.match(anahtar, /^m\w+\|[a-z0-9]+:[\w-]+$/);
    h.dugme(k, 'Mükellef Panosu (.xlsx)').click(); await h.tik(); assert.equal(h.cagri.find((c) => c[0] === 'xlsx-write')[1].sayfalar.length, 2);
    k.querySelectorAll('.by-cip button').find((b) => b.textContent.startsWith('Gecikmiş')).click(); assert.ok(k.textContent.includes('Kaya Tekstil A.Ş.'));
    h.dugme(k, 'Yeni Mükellef').click(); yaz(alan(k, 'Ad / unvan'), 'kaya tekstil a.ş.'); h.dugme(k, 'Mükellefi Kaydet').click(); assert.match(h.toast(), /zaten var/); h.dugme(k, 'Kapat').click();
    h.dugme(k, 'Mükellefi Düzenle').click(); const sil = h.dugme(k, 'Mükellefi Sil'); sil.click(); sil.click(); assert.deepEqual(h.db.mukellefler, []); assert.deepEqual(h.db.mukellefDurum, {}); assert.ok(Object.keys(h.db.silinenler).some((x) => x.startsWith('m:')));
  }
});

/* ================= 2027 yıl geçişi: son günler ve resmî tatil kaymaları ================= */
// Bağımsız hesap (VUK md. 18): kanuni gün hafta sonuna ya da resmî tatile rastlarsa izleyen ilk iş günü. 2027 tam gün tatilleri burada ayrıca yazılıdır:
// 1 Ocak · Ramazan Bayramı 9–11 Mart · 23 Nisan · 1 Mayıs · Kurban Bayramı 16–19 Mayıs (19 Mayıs dahil) · 15 Temmuz · 30 Ağustos · 29 Ekim
const TATIL27 = new Set(['01-01', '03-09', '03-10', '03-11', '04-23', '05-01', '05-16', '05-17', '05-18', '05-19', '07-15', '08-30', '10-29'].map((x) => `2027-${x}`));
const isGunu27 = (iso) => { let d = new Date(`${iso}T00:00:00Z`); while ([0, 6].includes(d.getUTCDay()) || TATIL27.has(d.toISOString().slice(0, 10))) d = new Date(d.getTime() + 86400000); return d.toISOString().slice(0, 10); };
const M27 = { id: 'm27', ad: 'Yıl Geçişi A.Ş.', tur: 'kurum', berat: 'ay', bas: '2026-12-01' }; const saat27 = (gun) => Date.parse(`${gun}T09:00:00+03:00`); const iki = (n) => String(n).padStart(2, '0');

test('2027 panosu: her ayın KDV-1, KDV-2 ve MUHSGK son günü kanuni günde ya da izleyen ilk iş günündedir; bayram ve hafta sonu kaymaları doğru', () => {
  const gorulen = new Map();
  for (let ay = 1; ay <= 12; ay++) {
    const k = K.kalemler(M27, {}, saat27(`2027-${iki(ay)}-05`), {}); k.forEach((x) => { if (!gorulen.has(x.id)) gorulen.set(x.id, x); }); const donem = ay === 1 ? '2026-12' : `2027-${iki(ay - 1)}`;
    for (const [tur, gun] of [['kdv1', 28], ['kdv2', 25], ['muhsgk', 26]]) { const x = k.find((y) => y.id === `${tur}:${donem}`); assert.ok(x, `${tur}:${donem}`); assert.equal(x.yasal, `2027-${iki(ay)}-${gun}`, x.id); assert.equal(x.son, isGunu27(x.yasal), x.id); assert.equal(x.kaydi, x.son !== x.yasal, x.id); assert.ok(x.tatilBilinir, '2027 tatil listesi uygulamada'); }
  }
  K.kalemler({ ...M27, tur: 'sahis', berat: 'yok', id: 'm28' }, {}, saat27('2027-03-05'), {}).forEach((x) => { if (!gorulen.has(x.id)) gorulen.set(x.id, x); });
  // Elle yazılmış beklenen günler (yardımcıdan bağımsız): tatile ya da hafta sonuna rastlayan son günler
  const BEKLENEN = { 'kdv1:2027-01': '2027-03-01', /* 28 Şubat Pazar */ 'kdv1:2027-02': '2027-03-29', /* 28 Mart Pazar */ 'kdv2:2027-03': '2027-04-26', /* 25 Nisan Pazar */ 'gecici:2027-1': '2027-05-20', /* 17 Mayıs Kurban Bayramı 2. günü; bayram 16–19 Mayıs */
    'muhsgk:2027-05': '2027-06-28', /* 26 Haziran Cumartesi */ 'kdv2:2027-06': '2027-07-26', /* 25 Temmuz Pazar */ 'kdv1:2027-07': '2027-08-31', /* 28 Ağustos Cumartesi, 30 Ağustos Pazartesi Zafer Bayramı */ 'kdv2:2027-08': '2027-09-27', 'muhsgk:2027-08': '2027-09-27', 'kdv1:2027-10': '2027-11-29', 'kdv2:2027-11': '2027-12-27', 'muhsgk:2027-11': '2027-12-27',
    'berat:2026-10': '2027-02-15', 'berat:2026-11': '2027-03-15', 'berat:2027-04': '2027-08-16', 'berat:2027-07': '2027-11-15',
    // Kaymayanlar: kanuni gün iş günü
    'kdv1:2026-12': '2027-01-28', 'muhsgk:2026-12': '2027-01-26', 'kdv2:2026-12': '2027-01-25', 'gecici:2026-4': '2027-02-17', 'gelir:2026': '2027-03-31', 'kurumlar:2026': '2027-04-30', 'gecici:2027-2': '2027-08-17', 'gecici:2027-3': '2027-11-17', 'kdv1:2027-11': '2027-12-28' };
  for (const [id, son] of Object.entries(BEKLENEN)) { const x = gorulen.get(id); assert.ok(x, `${id} panoda`); assert.equal(x.son, son, id); assert.equal(x.son, isGunu27(x.yasal), `${id} bağımsız hesapla aynı`); }
  // 28 Ekim 2027 öğleden sonra tatil (yarım gün): son gün kaymaz, "öğleden önce ver" notu için işaretlenir
  const ekim = gorulen.get('kdv1:2027-09'); assert.deepEqual([ekim.son, ekim.yarimGun, ekim.kaydi], ['2027-10-28', true, false]);
});

test('2027 panosu: bayram haftasında kaymış son gün gecikmiş sayılmaz; 2026 dönemlerinin 2027\'deki günleri ve durum akışı aynı çalışır', () => {
  // 18 Mayıs 2027 (Kurban Bayramı 3. günü): geçici vergi 2027/1'in kanuni günü 17 Mayıs geçti ama son gün 20 Mayıs Perşembe
  const p = K.pano([M27], {}, saat27('2027-05-18'), {}); const g = p.mukellefler[0].kalemler.find((x) => x.id === 'gecici:2027-1'); assert.deepEqual([g.yasal, g.son, g.gunAd, g.kalan, g.acil, g.gecikti, g.kaydi], ['2027-05-17', '2027-05-20', 'Perşembe', 2, true, false, true]); assert.equal(p.ozet.acil, 1);
  // Ocak 2027: Aralık 2026 dönemleri ve 2026 4. dönem geçici vergi takvimde; takip başlangıcından önceki dönem gecikmiş görünmez
  const yeni = { ...M27, bas: '2027-01-01' }; const oc = K.kalemler(yeni, {}, saat27('2027-01-04'), {}); assert.deepEqual(oc.map((x) => [x.id, x.son]), [['berat:2026-09', '2027-01-14'], ['kdv2:2026-12', '2027-01-25'], ['muhsgk:2026-12', '2027-01-26'], ['kdv1:2026-12', '2027-01-28']]); assert.equal(oc.filter((x) => x.gecikti).length, 0);
  assert.deepEqual(K.kalemler(yeni, {}, saat27('2027-02-01'), {}).filter((x) => x.kalan >= 0).map((x) => [x.id, x.son]), [['berat:2026-10', '2027-02-15'], ['gecici:2026-4', '2027-02-17'], ['kdv2:2027-01', '2027-02-25'], ['muhsgk:2027-01', '2027-02-26'], ['kdv1:2027-01', '2027-03-01']], 'Ocak 2027 dönemi: 28 Şubat Pazar olduğu için KDV-1 1 Mart Pazartesi');
  // Durum: 1 Mart 2027'de (kaymış son gün) verilen KDV-1 gecikmiş sayılmaz
  const mart = saat27('2027-03-01'); const kdv = K.kalemler(M27, {}, mart, {}).find((x) => x.id === 'kdv1:2027-01'); assert.deepEqual([kdv.son, kdv.kalan, kdv.gecikti, kdv.acil], ['2027-03-01', 0, false, true]); const d = K.durumKoy({}, 'm27', 'kdv1:2027-01', 'verildi', mart); assert.equal(K.kalemler(M27, d, mart, {}).find((x) => x.id === 'kdv1:2027-01').bitti, true);
  // Kayıtlı süre uzatımı 2027'de de kaymış günün önüne geçer
  const uz = K.kalemler(M27, {}, saat27('2027-05-18'), { 'gecici:2027-1': { tarih: '2027-05-24', not: 'Sirküler', ts: 1 } }).find((x) => x.id === 'gecici:2027-1'); assert.equal(uz.son, '2027-05-24');
});

test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; sayfada bir kez ve doğru sırada; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/mukellef.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, 'mükellef panosu yereldir');
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/mukellef.js"').length, 2);
  assert.ok(sira('vergi_takvimi') < sira('mukellef') && sira('kapanis_liste') < sira('mukellef') && sira('mukellef') < sira('sesli_niyet'), 'Mevzuat: Takvim → Kapanış → Mükellefler');
  assert.equal((s.slice(s.indexOf('class="mod-secici"'), s.indexOf('class="ust-araclar"')).match(/<button/g) || []).length, 6, 'üst sekme sayısı değişmedi');
  assert.match(src('renderer/vergi_takvimi.js'), /const tumu = \(an, o, uzatma\) => \{ const b = bugun\(an\); return donemler\(b, o \|\| \{\}\)\.map\(\(k\) => tamamla\(k, uzatma, b\)\); \};/, 'tarih tek kaynaktan');
  assert.doesNotMatch(k, /new Date\(Date\.UTC|nextBusinessDay|getUTCDay/, 'mükellef panosu son gün hesaplamaz');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/pano\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); if (typeof derle.scriptList === 'function') { const l = derle.scriptList(s); for (const f of ['mukellef', 'telefon_belge']) assert.ok(l.includes(`renderer/${f}.js`), `PWA kabuğu: ${f}`); }
});
