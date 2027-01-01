'use strict';
// Çoklu mükellef panosu (renderer/mukellef.js) ve 13 haftalık nakit akışı / vergi projeksiyonu (renderer/nakit.js): hesap, şema, yedek, senkron ve ekran
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const K = require('../renderer/mukellef.js'); const N = require('../renderer/nakit.js'); const T = require('../renderer/vergi_takvimi.js'); const V = require('../renderer/veri.js'); const Y = require('../renderer/yedek.js'); const L = require('../renderer/silme.js'); const S = require('../renderer/senkron.js'); const XY = require('../renderer/xlsx_yaz.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const an = Date.parse('2026-12-29T09:00:00+03:00'); const kr = (x) => Math.round(x * 100);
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

/* ================= 2) Nakit akışı ve vergi projeksiyonu ================= */
const PLAN = (() => { let p = { acilis: '250.000', vergi: { kdv1: '180.000', muhsgk: 95000 } }; p = N.kalemKaydet(p, { id: 'a', ad: 'Maaşlar', yon: 'cikis', tutar: '420.000', tarih: '2026-12-31', tekrar: 'ay' }, 1); p = N.kalemKaydet(p, { id: 'b', ad: 'Kira', yon: 'cikis', tutar: 60000, tarih: '2027-01-05', tekrar: 'ay' }, 1); p = N.kalemKaydet(p, { id: 'c', ad: 'ABC tahsilat', yon: 'giris', tutar: 900000, tarih: '2027-01-15' }, 1); return N.kalemKaydet(p, { id: 'd', ad: 'Haftalık satış', yon: 'giris', tutar: 120000, tarih: '2026-12-30', tekrar: 'hafta' }, 1); })();
const TAKVIM = T.tumu(an, { mukellef: 'kurum', berat: 'ay' }, {}).filter((k) => k.tur !== 'berat');

test('Nakit kalemi: ad, tutar ve tarih zorunlu; tekrar günleri (haftalık, aylık, ay sonu kısaltması, bitiş) doğru açılır', () => {
  assert.throws(() => N.kalemTemiz({ ad: '', tutar: 5, tarih: '2027-01-01' }), /adını/); assert.throws(() => N.kalemTemiz({ ad: 'K', tutar: 0, tarih: '2027-01-01' }), /sıfırdan büyük/); assert.throws(() => N.kalemTemiz({ ad: 'K', tutar: 5, tarih: '2027-02-30' }), /tarihi seç/); assert.throws(() => N.kalemTemiz({ ad: 'K', tutar: 5, tarih: '2027-02-01', tekrar: 'ay', bitis: '2027-01-01' }), /bitiş tarihi/);
  assert.deepEqual(N.gunler({ tarih: '2026-12-31', tekrar: 'ay', bitis: '' }, '2026-12-29', '2027-03-28'), ['2026-12-31', '2027-01-31', '2027-02-28'], '31’i olmayan ayda ay sonu'); assert.deepEqual(N.gunler({ tarih: '2026-12-30', tekrar: 'hafta', bitis: '2027-01-13' }, '2026-12-29', '2027-03-28'), ['2026-12-30', '2027-01-06', '2027-01-13']);
  assert.deepEqual(N.gunler({ tarih: '2026-12-01', tekrar: 'yok', bitis: '' }, '2026-12-29', '2027-03-28'), [], 'bugünden önceki tek seferlik hareket açılış bakiyesindedir'); assert.deepEqual(N.gunler({ tarih: '2026-10-05', tekrar: 'ay', bitis: '' }, '2026-12-29', '2027-02-10'), ['2027-01-05', '2027-02-05']);
  assert.equal(N.pazartesi('2026-12-29'), '2026-12-28'); assert.equal(N.pazartesi('2027-01-03'), '2026-12-28'); assert.equal(N.ayEkle('2027-01-31', 1), '2027-02-28');
  const p = N.planTemiz({ acilis: '-5.000,50', kalemler: [{ id: 'x', ad: 'K', tutar: '10', tarih: '2027-01-01' }, { id: 'y', ad: '', tutar: 1, tarih: 'kötü' }], vergi: { kdv1: '100', uydurma: 5, kdv2: 0 }, gecikme: '15', kesinti: 250 }); assert.deepEqual([p.acilis, p.kalemler.length, p.vergi, p.gecikme, p.kesinti], [-5000.5, 1, { kdv1: 100 }, 15, 100]);
  let cok = {}; for (let i = 0; i < N.EN_COK; i++) cok = N.kalemKaydet(cok, { id: `k${i}`, ad: 'K', tutar: 1, tarih: '2027-01-01' }, 1); assert.throws(() => N.kalemKaydet(cok, { id: 'yeni', ad: 'K', tutar: 1, tarih: '2027-01-01' }, 1), /en çok 300/); assert.equal(N.kalemSil(cok, 'k0', 2).kalemler.length, 299);
});

test('Projeksiyon: 13 hafta kuruşu kuruşuna yürür; vergiler takvimin son gününe düşer; en düşük bakiye gün gün bulunur ve açık uyarılır', () => {
  const r = N.projeksiyon(PLAN, { an, takvim: TAKVIM }); assert.equal(r.haftalar.length, 13); assert.deepEqual([r.ozet.bugun, r.ozet.ufuk, r.haftalar[0].bas, r.haftalar[0].bit, r.haftalar[12].bit], ['2026-12-29', '2027-03-28', '2026-12-29', '2027-01-03', '2027-03-28']);
  let bakiye = kr(r.ozet.acilis); r.haftalar.forEach((w) => { assert.equal(kr(w.acilis), bakiye, `${w.no}. hafta açılışı önceki kapanıştır`); bakiye += kr(w.giris) - kr(w.cikis) - kr(w.vergi); assert.equal(kr(w.kapanis), bakiye); }); assert.equal(r.ozet.son, r.haftalar[12].kapanis);
  assert.deepEqual(r.haftalar.slice(0, 5).map((w) => [w.giris, w.cikis, w.vergi, w.kapanis]), [[120000, 420000, 0, -50000], [120000, 60000, 0, 10000], [1020000, 0, 0, 1030000], [120000, 0, 0, 1150000], [120000, 420000, 275000, 575000]]);
  const vergi = r.hareketler.filter((x) => x.tur === 'vergi'); vergi.forEach((x) => { const t = TAKVIM.find((k) => `${k.ad} · ${k.donem}` === x.ad); assert.ok(t && t.son === x.tarih, x.ad); }); assert.deepEqual(r.vergiAy.map((x) => [x.ay, x.toplam]), [['2027-01', 275000], ['2027-02', 95000], ['2027-03', 275000]]); assert.equal(r.ozet.vergi, 645000);
  // Hafta sonu +10.000 ile kapanıyor ama Salı günü kira çıkınca kasa −110.000: gün gün aranır
  assert.deepEqual(r.ozet.dip, { tarih: '2027-01-05', tutar: -110000, hafta: 2 }); assert.deepEqual(r.ozet.ilk, { tarih: '2026-12-31', tutar: -50000, hafta: 1 }, 'ilk açık maaş günüdür'); assert.equal(r.ozet.acikHafta, 1);
  const acik = r.uyari.find((u) => u.tur === 'acik'); assert.match(acik.mesaj, /ilk kez 31\.12\.2026 tarihinde eksiye düşüyor \(1\. hafta, 50\.000,00 TL açık\); en derin nokta 05\.01\.2027: 110\.000,00 TL \(2\. hafta\)/); assert.match(acik.mesaj, /Maaşlar 420\.000,00 TL/);
  const tek = N.projeksiyon({ acilis: 100, kalemler: [{ id: 'x', ad: 'Kira', yon: 'cikis', tutar: 500, tarih: '2027-01-05' }] }, { an }); assert.deepEqual([tek.ozet.ilk.tarih, tek.ozet.dip.tarih], ['2027-01-05', '2027-01-05']); assert.match(tek.uyari[0].mesaj, /^Kasa 05\.01\.2027 tarihinde 400,00 TL açık veriyor \(2\. hafta\)\./);
  assert.equal(N.projeksiyon({ acilis: -5 }, { an }).ozet.ilk.tarih, '2026-12-29', 'açılış eksideyse ilk açık bugündür');
  // Aynı gün ödeme tahsilattan önce çıkarsa eksi, gün sonu artı: bu açık değil "gün içi sıkışma"dır; rakamlar gün sonu bakiyesidir
  const gi = N.projeksiyon({ acilis: 250000, kalemler: [{ id: 'k', ad: 'Kira', yon: 'cikis', tutar: 60000, tarih: '2026-12-29' }, { id: 'm', ad: 'Maaşlar', yon: 'cikis', tutar: 320000, tarih: '2026-12-30' }, { id: 't', ad: 'ABC tahsilat', yon: 'giris', tutar: 180000, tarih: '2026-12-30' }] }, { an });
  assert.deepEqual([gi.ozet.ilk, gi.ozet.dip, gi.ozet.gunIci, gi.ozet.acikHafta], [null, { tarih: '2026-12-30', tutar: 50000, hafta: 1 }, { tarih: '2026-12-30', tutar: -130000, gunSonu: 50000, hafta: 1 }, 0]); assert.equal(gi.uyari.filter((u) => u.tur === 'acik').length, 0);
  assert.match(gi.uyari.find((u) => u.tur === 'gunici').mesaj, /^Gün içi sıkışma: 30\.12\.2026 günü ödemeler tahsilattan önce çıkarsa kasa 130\.000,00 TL eksiye düşer; gün sonu bakiyesi 50\.000,00 TL\./); assert.equal(r.ozet.gunIci, null, 'gün sonu açığından sonraki sıkışma ayrıca yazılmaz');
  const once = N.projeksiyon({ acilis: 100, kalemler: [{ id: 'a', ad: 'Ödeme', yon: 'cikis', tutar: 150, tarih: '2026-12-30' }, { id: 'b', ad: 'Tahsilat', yon: 'giris', tutar: 150, tarih: '2026-12-30' }, { id: 'c', ad: 'Kira', yon: 'cikis', tutar: 500, tarih: '2027-01-05' }] }, { an }); assert.deepEqual([once.ozet.gunIci.tarih, once.ozet.ilk.tarih, once.uyari.map((u) => u.tur)], ['2026-12-30', '2027-01-05', ['acik', 'gunici']], 'açıktan önceki sıkışma da yazılır');
  assert.match(r.uyari.find((u) => u.tur === 'vergi').mesaj, /645\.000,00 TL vergi ödemesi var: toplam çıkışın %31/); assert.match(r.uyari.find((u) => u.tur === 'eksik').mesaj, /girmeyen vergiler: KDV-2, Geçici vergi/, 'tahmini yazılmayan vergi için tutar uydurulmaz');
  const bos = N.projeksiyon({}, { an, takvim: TAKVIM }); assert.deepEqual([bos.ozet.son, bos.ozet.dip.tutar, bos.ozet.ilk, bos.hareketler.length, bos.uyari.filter((u) => u.tur === 'acik').length], [0, 0, null, 0, 0]);
  // Mükellef panosunda "Ödendi" olan vergi düşülür
  const odenen = N.projeksiyon(PLAN, { an, takvim: TAKVIM, odendi: (k) => k.id === 'kdv1:2026-12' }); assert.equal(odenen.ozet.vergi, 645000 - 180000);
});

test('Senaryo: tahsilat gecikir ve eksik gelirse yalnız girişler kayar ve azalır; ufkun dışına taşan tahsilat ayrıca yazılır', () => {
  const taban = N.projeksiyon(PLAN, { an, takvim: TAKVIM }); const s = N.projeksiyon({ ...PLAN, gecikme: 20, kesinti: 10 }, { an, takvim: TAKVIM });
  assert.equal(s.ozet.cikis, taban.ozet.cikis); assert.equal(s.ozet.vergi, taban.ozet.vergi); assert.ok(s.ozet.giris < taban.ozet.giris); assert.equal(s.hareketler.find((x) => x.ad === 'ABC tahsilat').tarih, '2027-02-04'); assert.equal(s.hareketler.find((x) => x.ad === 'ABC tahsilat').tutar, 810000);
  assert.equal(kr(s.ozet.giris) + kr(s.ozet.kayan), Math.round(kr(taban.ozet.giris) * 0.9), 'kayan + gelen = %90'); assert.ok(s.ozet.dip.tutar < taban.ozet.dip.tutar && s.ozet.acikHafta > taban.ozet.acikHafta); assert.match(s.uyari.find((u) => u.tur === 'kayan').mesaj, /ufkun dışına kayıyor/);
  assert.equal(N.projeksiyon({ ...PLAN, kesinti: 100 }, { an, takvim: TAKVIM }).ozet.giris, 0);
});

test('Excel: haftalık sayfa formüllüdür (açılış = önceki kapanış, kapanış = açılış + giriş − çıkış − vergi); hareket ve vergi sayfaları eksiksizdir', async () => {
  const r = N.projeksiyon(PLAN, { an, takvim: TAKVIM }); const b = N.excelBelge(r, 'Kaya'); assert.deepEqual(b.sayfalar.map((s) => s.ad), ['Haftalık Nakit', 'Hareketler', 'Vergi Projeksiyonu']); assert.deepEqual(b.sayfalar[0].satirlar[1][1], { v: -50000, f: 'F2' }); assert.deepEqual(b.sayfalar[0].satirlar[1][5], { v: 10000, f: 'B3+C3-D3-E3' });
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); const s = w.worksheets[0]; assert.equal(s.getRow(3).getCell(6).value.formula, 'B3+C3-D3-E3'); assert.equal(s.getRow(3).getCell(2).value.formula, 'F2'); assert.equal(s.getRow(2).getCell(2).value, 250000); assert.equal(w.worksheets[1].rowCount, r.hareketler.length + 1);
  assert.equal(N.grafik(r).seriler[0].degerler.length, 13); assert.match(N.haftaAdi(r.haftalar[0]), /^1\. hafta \(29\.12–03\.01\)$/);
});

/* ================= 3) Şema, yedek, senkron ================= */
test('Depo şeması, yedek ve senkron: yeni kayıtlar temizlenir, biçim 5 ile taşınır, en yeni kazanır; silinen mükellef ve nakit kalemi öbür cihazdan geri gelmez', () => {
  assert.deepEqual(V.clean('mukellefler', [{ id: 'm1', ad: 'Kaya', yuk: ['kdv1', 'kdv1', 'zz'], vkn: '123', bas: '2026-12-29', ts: 5, fazla: 1 }, { id: 'kötü id', ad: 'X' }, { id: 'm3', ad: 'constructor' }]), [{ id: 'm1', ad: 'Kaya', tur: 'kurum', berat: 'ay', yuk: ['kdv1'], vkn: '', bas: '2026-12-29', not: '', ts: 5 }]);
  assert.deepEqual(V.clean('mukellefDurum', { 'm1|kdv1:2026-11': { d: 'verildi', ts: 5, x: 1 }, 'm1|x': { d: 'yok' }, '__proto__|a:b': { d: 'hazir' }, kötü: { d: 'hazir' } }), { 'm1|kdv1:2026-11': { d: 'verildi', ts: 5 } });
  const np = V.clean('nakitPlan', { genel: { acilis: -5, kalemler: [{ id: 'a', ad: 'K', tutar: 5, tarih: '2027-01-05', tekrar: 'ay', fazla: 1 }, { id: 'b', ad: '', tutar: 5, tarih: 'x' }], vergi: { kdv1: 10, zz: 5 }, gecikme: 15, kesinti: 200 }, constructor: {} }); assert.deepEqual(Object.keys(np), ['genel']); assert.deepEqual([np.genel.acilis, np.genel.kalemler.length, np.genel.vergi, np.genel.gecikme, np.genel.kesinti], [-5, 1, { kdv1: 10 }, 15, 0]); assert.ok(!('fazla' in np.genel.kalemler[0]));
  const A = { mukellefler: [{ ...KAYA, ts: 1 }, { ...DEMIR, ts: 1 }], mukellefDurum: { 'm2|kdv1:2026-11': { d: 'verildi', ts: 2 } }, nakitPlan: { genel: { acilis: 1, kalemler: [{ id: 'k1', ad: 'Kira', yon: 'cikis', tutar: 5, tarih: '2027-01-05', ts: 1 }, { id: 'k2', ad: 'Maaş', yon: 'cikis', tutar: 5, tarih: '2027-01-05', ts: 1 }], ts: 1 } } };
  const yedek = Y.create(A); assert.equal(JSON.parse(yedek).bicim, 5); assert.match(Y.summary(Y.parse(yedek).veri), /2 mükellef · 1 nakit planı/); assert.equal(JSON.parse(Y.create({ mukellefDurum: A.mukellefDurum })).bicim, 1);
  const m = Y.mergeInto({ mukellefDurum: { 'm2|kdv1:2026-11': { d: 'odendi', ts: 20 } }, nakitPlan: { genel: { acilis: 99, kalemler: [{ id: 'k1', ad: 'Kira eski', yon: 'cikis', tutar: 1, tarih: '2027-01-05', ts: 0 }, { id: 'k3', ad: 'Kredi', yon: 'cikis', tutar: 2, tarih: '2027-01-31', ts: 1 }], ts: 50 } } }, Y.parse(yedek).veri);
  assert.deepEqual(m.mukellefDurum, { 'm2|kdv1:2026-11': { d: 'odendi', ts: 20 } }, 'durumda en yeni kalır'); assert.equal(m.nakitPlan.genel.acilis, 99, 'açılış en son değişen plandan'); assert.deepEqual(m.nakitPlan.genel.kalemler.map((x) => x.ad).sort(), ['Kira', 'Kredi', 'Maaş']);
  // Silme izi: A'da m2 ve k2 silinir; B'de hâlâ dururlar; birleştirince geri gelmezler ve m2'nin durumu da düşer
  let iz = L.izle(A, { mukellefler: [A.mukellefler[0]], nakitPlan: { genel: { ...A.nakitPlan.genel, kalemler: [A.nakitPlan.genel.kalemler[0]] } } }, 1000); assert.deepEqual(Object.keys(iz).sort(), ['m:m2', 'n:genel|k2']);
  const A2 = { ...A, mukellefler: [A.mukellefler[0]], mukellefDurum: {}, nakitPlan: { genel: { ...A.nakitPlan.genel, kalemler: [A.nakitPlan.genel.kalemler[0]] } }, silinenler: iz }; const paket = S.icerikOku(S.icerik(A2, Object.keys(S.KAPSAM), { now: new Date(2000) })); assert.deepEqual(paket.bolumler, ['pano']);
  const y = S.yama(A, paket, 'birlestir', 3000); assert.deepEqual([y.mukellefler.map((x) => x.id), Object.keys(y.mukellefDurum), y.nakitPlan.genel.kalemler.map((x) => x.id)], [['m1'], [], ['k1']]); assert.deepEqual(S.KAPSAM.pano[1], ['mukellefler', 'mukellefDurum', 'nakitPlan']); assert.ok(S.KAPSAM.basvuru[1].includes('teklifler'));
  assert.deepEqual(V.clean('silinenler', { 'm:m2': { ts: 5 }, 't:t1': { ts: 6 }, 'n:genel|k2': { ts: 7 }, 'z:x': { ts: 8 } }), { 'n:genel|k2': { ts: 7 }, 't:t1': { ts: 6 }, 'm:m2': { ts: 5 } });
});

/* ================= 4) Ekran ================= */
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

test('Nakit ekranı: kalem eklenir, haftalık tablo ve açık uyarısı görünür; vergi tahmini projeksiyona girer; plan mükellefe bağlanınca ödenen vergi düşer', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, seed: { mukellefler: [{ ...KAYA, bas: '2026-12-01', ts: 1 }], mukellefDurum: {} } }); assert.ok(h.run("MODUL.ac('studyo','nakit')")); const k = h.el('bolum_nakit'); assert.ok(k.textContent.includes('Henüz nakit kalemi yok'));
    yaz(alan(k, 'Açılış bakiyesi'), '100.000'); assert.equal(h.db.nakitPlan.genel.acilis, 100000); h.ilerlet(1); assert.equal(alan(k, 'Açılış bakiyesi').value, '100.000'); h.dugme(k, 'Yeni Nakit Kalemi').click(); yaz(alan(k, 'Kalem'), 'Maaşlar'); yaz(alan(k, 'Tutar'), '420.000'); yaz(alan(k, 'Tarih'), '2026-12-31'); yaz(alan(k, 'Tekrar'), 'ay'); h.dugme(k, 'Kalemi Kaydet').click();
    assert.match(h.toast(), /Nakit kalemi kaydedildi/); assert.deepEqual(h.db.nakitPlan.genel.kalemler.map((x) => [x.ad, x.yon, x.tutar, x.tekrar]), [['Maaşlar', 'cikis', 420000, 'ay']]); assert.ok(k.textContent.includes('Nakit açığı:') && k.textContent.includes('ilk kez 31.12.2026 tarihinde eksiye düşüyor (2. hafta, 320.000,00 TL açık)') && k.textContent.includes('İlk açık (31.12.2026)'), k.textContent.slice(300, 900));
    assert.equal(k.querySelectorAll('table')[0].querySelectorAll('tr').length, 14, 'başlık + 13 hafta'); assert.equal(k.querySelector('details').open, true, 'tahmin yokken bölüm açık başlar'); yaz(alan(k, 'KDV-1'), '50.000'); alan(k, 'MUHSGK').focus(); assert.equal(h.db.nakitPlan.genel.vergi.kdv1, 50000); h.ilerlet(1); assert.ok(k.textContent.includes('KDV-1 · Aralık 2026 (vergi)'));
    assert.equal(k.querySelector('details').open, true, 'tahmin yazarken bölüm kapanmaz'); assert.equal(h.sayfa.document.activeElement, alan(k, 'MUHSGK'), 'odak sıradaki tahmin kutusunda');
    h.dugme(k, 'Nakit Planı (.xlsx)').click(); await h.tik(); assert.equal(h.cagri.find((c) => c[0] === 'xlsx-write')[1].sayfalar[0].satirlar.length, 13);
    // Mükellefe bağlı plan: aynı vergi tahmini; panoda "Ödendi" işaretlenen kalem projeksiyondan çıkar
    yaz(alan(k, 'Plan'), 'm1'); h.ilerlet(1); yaz(alan(k, 'KDV-1'), '70.000'); h.ilerlet(1); assert.equal(h.db.nakitPlan.m1.vergi.kdv1, 70000); assert.equal(h.db.nakitPlan.genel.vergi.kdv1, 50000, 'planlar ayrıdır'); assert.ok(k.textContent.includes('KDV-1 · Aralık 2026 (vergi)'));
    h.run(`store.set('mukellefDurum', { 'm1|kdv1:2026-12': { d: 'odendi', ts: 5 }, 'm1|kdv1:2026-11': { d: 'odendi', ts: 5 } })`); h.run("MODUL.ac('studyo','nakit')"); assert.ok(!k.textContent.includes('KDV-1 · Aralık 2026 (vergi)'), 'ödenen vergi düşer');
    const ozet = h.run('NAKIT_OZET()'); assert.deepEqual([...ozet].map((x) => x.ad), ['Genel', 'Kaya Tekstil A.Ş.']); assert.ok(ozet[0].r.ozet.dip.tutar < 0);
    yaz(alan(k, 'Plan'), 'genel'); h.ilerlet(1); h.dugme(k, 'Kalemi Düzenle').click(); const sil = h.dugme(k, 'Kalemi Sil'); sil.click(); sil.click(); assert.deepEqual(h.db.nakitPlan.genel.kalemler, []); assert.ok(Object.keys(h.db.silinenler).some((x) => x.startsWith('n:genel|')));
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

test('2027 nakit akışı: vergi çıkışları 2027 son günlerine düşer (25 Nisan Pazar → 26, bayramdaki geçici vergi 20 Mayıs, 26 Haziran Cumartesi → 28); haftalar kuruşu kuruşuna yürür', () => {
  const an27 = saat27('2027-04-26'); const takvim = T.tumu(an27, { mukellef: 'kurum', berat: 'ay' }, {}).filter((k) => k.tur !== 'berat'); const r = N.projeksiyon({ acilis: '2.000.000', vergi: { kdv1: '180.000', kdv2: 20000, muhsgk: 95000, gecici: 150000, yillik: 400000 } }, { an: an27, takvim });
  assert.deepEqual([r.ozet.bugun, r.ozet.ufuk, r.ozet.vergi, r.ozet.son], ['2027-04-26', '2027-07-25', 1435000, 565000]);
  assert.deepEqual(r.hareketler.filter((x) => x.tur === 'vergi').map((x) => [x.tarih, x.ad, x.tutar]), [['2027-04-26', 'KDV-2 · Mart 2027', 20000], ['2027-04-26', 'MUHSGK · Mart 2027', 95000], ['2027-04-28', 'KDV-1 · Mart 2027', 180000], ['2027-04-30', 'Kurumlar vergisi · 2026 yılı', 400000], ['2027-05-20', 'Geçici vergi · 2027 1. dönem', 150000], ['2027-05-25', 'KDV-2 · Nisan 2027', 20000], ['2027-05-26', 'MUHSGK · Nisan 2027', 95000], ['2027-05-28', 'KDV-1 · Nisan 2027', 180000], ['2027-06-25', 'KDV-2 · Mayıs 2027', 20000], ['2027-06-28', 'KDV-1 · Mayıs 2027', 180000], ['2027-06-28', 'MUHSGK · Mayıs 2027', 95000]]);
  assert.deepEqual(r.vergiAy.map((x) => [x.ay, x.toplam]), [['2027-04', 695000], ['2027-05', 445000], ['2027-06', 295000]]); assert.deepEqual(r.haftalar.map((w) => w.vergi), [695000, 0, 0, 150000, 295000, 0, 0, 0, 20000, 275000, 0, 0, 0], 'bayram haftasında (17–23 Mayıs) yalnız 20 Mayıs\'a kayan geçici vergi');
  let bakiye = kr(r.ozet.acilis); r.haftalar.forEach((w) => { assert.equal(kr(w.acilis), bakiye); bakiye += kr(w.giris) - kr(w.cikis) - kr(w.vergi); assert.equal(kr(w.kapanis), bakiye); });
  // 26 Temmuz'a kayan KDV-2 (25 Temmuz Pazar) 13 haftalık ufkun (25 Temmuz) dışındadır: bu projeksiyona girmez
  assert.ok(!r.hareketler.some((x) => x.ad === 'KDV-2 · Haziran 2027')); assert.equal(takvim.find((k) => k.id === 'kdv2:2027-06').son, '2027-07-26');
});
test('Kırmızı çizgiler: yeni dosyalarda innerHTML / eval / ağ ve model çağrısı yok; sayfada bir kez ve doğru sırada; PWA kabuğu ve test zinciri doğru', () => {
  for (const f of ['mukellef', 'nakit']) { const k = src(`renderer/${f}.js`); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/, f); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, `${f} yereldir`); }
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); for (const f of ['mukellef', 'nakit']) assert.equal(s.split(`src="renderer/${f}.js"`).length, 2, f);
  assert.ok(sira('vergi_takvimi') < sira('mukellef') && sira('kapanis_liste') < sira('mukellef') && sira('mukellef') < sira('nakit') && sira('hizli_hesap') < sira('nakit') && sira('nakit') < sira('sesli_niyet'), 'Mevzuat: Takvim → Kapanış → Mükellefler · Stüdyo: Hesaplayıcı → Nakit Akışı');
  assert.equal((s.slice(s.indexOf('class="mod-secici"'), s.indexOf('class="ust-araclar"')).match(/<button/g) || []).length, 6, 'üst sekme sayısı değişmedi');
  assert.match(src('renderer/vergi_takvimi.js'), /const tumu = \(an, o, uzatma\) => \{ const b = bugun\(an\); return donemler\(b, o \|\| \{\}\)\.map\(\(k\) => tamamla\(k, uzatma, b\)\); \};/, 'tarih tek kaynaktan');
  assert.doesNotMatch(src('renderer/mukellef.js'), /new Date\(Date\.UTC|nextBusinessDay|getUTCDay/, 'mükellef panosu son gün hesaplamaz');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/pano\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); if (typeof derle.scriptList === 'function') { const l = derle.scriptList(s); for (const f of ['teklif', 'mukellef', 'nakit', 'asistan', 'telefon_belge']) assert.ok(l.includes(`renderer/${f}.js`), `PWA kabuğu: ${f}`); }
});
