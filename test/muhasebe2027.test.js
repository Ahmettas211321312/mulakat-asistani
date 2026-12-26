'use strict';
// Muhasebe denetimi ve 2027 geçiş paketi: 6 kritik (P0) ve 5 önemli (P1) düzeltme, tarih ve kesinleşme bazlı had tablosu, 5 TFRS/TMS konusu,
// 2027 takvim notu. Her madde için en az bir regresyon testi vardır; ağ ve gerçek pencere yoktur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ExcelJS = require('exceljs');
const { renderer } = require('./canli_ortam');
const MUH = require('../renderer/tr_muhasebe_2026');
const M = require('../renderer/beyanname_motoru');
const F = require('../renderer/fatura');
const FIN = require('../renderer/finans');
const HES = require('../renderer/hesap');
const DEN = require('../renderer/denetim');
const SEK = require('../renderer/tr_sektor_yevmiye');
const XY = require('../renderer/xlsx_yaz');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir

/* ---------- Ortak yardımcılar ---------- */
const tl = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const yakin = (a, b, e = 0.011) => assert.ok(typeof a === 'number' && Math.abs(a - b) <= e, `${a} ≈ ${b}`);
// [kod, ad, bakiye (+ borç, − alacak), borç toplamı?, alacak toplamı?] → dengeli mizan (fark 500 Sermaye'ye)
function miz(l) {
  const t = l.reduce((n, x) => n + x[2], 0); const s = [...l, ['500', 'Sermaye', -t]].map(([k, ad, b, B = Math.max(0, b), A = Math.max(0, -b)]) => [k, ad, tl(B), tl(A), tl(Math.max(0, b)), tl(Math.max(0, -b))].join(';'));
  return M.oku(M.metinOku(['Hesap Kodu;Hesap Adı;Borç;Alacak;Borç Bakiye;Alacak Bakiye', ...s].join('\n')), 'mizan.csv');
}
// [gün.ay.yıl, fiş, kod, ad, borç, alacak]
const muavin = (l) => M.oku(M.metinOku(['Tarih;Fiş No;Hesap Kodu;Hesap Adı;Borç;Alacak', ...l.map((x) => [x[0], x[1], x[2], x[3], x[4] ? tl(x[4]) : '', x[5] ? tl(x[5]) : ''].join(';'))].join('\n')), 'muavin.csv');
const beyan = (veri, id, o = {}, g = {}) => M.hazirla(veri, { yil: 2026, ay: 1, sektor: 'yazilim', ...o }, Object.fromEntries(Object.entries(g).map(([k, x]) => [`${id}.${k}`, x])), [id]).beyan.find((b) => b.id === id);
const deger = (b, k) => { const x = b.satirlar.find((y) => y.k === k); assert.ok(x, `${b.id}.${k} satırı yok`); return x.v; };
const alan = (b, k) => b.alanlar.find((a) => a.k === `${b.id}.${k}`);
const fisler = (b) => b.fisler.map((f) => [f.ad, f.satirlar.map((x) => [x.kod, x.borc, x.alacak])]);
const denkFis = (l) => l.forEach((f) => assert.equal(Math.round(f.satirlar.reduce((t, x) => t + x.borc - x.alacak, 0) * 100), 0, f.ad));
const kdv = (matrah, oran, tutar) => [{ matrah, oran, tutar }];
const isle = (j, secim = {}) => F.isle(F.coz({ belgeVar: true, tarih: '18.12.2026', ...j }), { bugun: '2027-06-30', ...secim });
const satir = (s) => s.satirlar.map((x) => [x.fis, x.kod, x.borc, x.alacak]);
function denk(s) { assert.equal(s.tamam, true, JSON.stringify(s.hatalar)); const f = {}; s.satirlar.forEach((x) => { f[x.fis] = (f[x.fis] || 0) + Math.round(x.borc * 100) - Math.round(x.alacak * 100); }); Object.entries(f).forEach(([k, v]) => assert.equal(v, 0, `fiş ${k}`)); }
function red(s, alan_, re) { assert.equal(s.tamam, false); assert.deepEqual([s.satirlar.length, s.okuma], [0, '']); assert.ok(s.hatalar.some((x) => x.alan === alan_ && re.test(x.mesaj)), JSON.stringify(s.hatalar)); }

/* ================= P0-1: tevkifatlı satışta KDV-1 matrahı ================= */
const TEV = [['120', 'Alıcılar', 110000], ['391.01', 'Hesaplanan KDV %20', -10000], ['600', 'Yurt İçi Satışlar', -100000]]; // 100.000 TL + KDV, 5/10 tevkifat
test('P0-1: 100.000 TL tevkifatlı satışın matrahı 391\'den 50.000 TL diye bulunmaz; ayrıştırma sorulur, fiş üretilmez', () => {
  for (const o of [{ ay: 1 }, { ay: 3, kapsam: 'donem' }]) {
    const b = beyan(miz(TEV), 'kdv1', o); assert.ok(b.kilitli && !b.fisler.length && b.sonuc === null); assert.deepEqual([deger(b, 'm20'), deger(b, 'bedel'), deger(b, 'hes')], [null, null, null], 'yarım matrah yazılmaz');
    assert.deepEqual(b.alanlar.filter((a) => a.eksik && a.zorunlu).map((a) => a.k), ['kdv1.tevM', 'kdv1.tevK', 'kdv1.disi']); assert.deepEqual([alan(b, 'tevM').oneri, alan(b, 'tevK').oneri], [100000, 10000], 'öneri yalnız öneridir: alan boş kalır'); assert.ok(b.rehber.some((x) => /%20/.test(x.satir) && x.v === null));
  }
});
test('P0-1: doğru ayrıştırmada matrah 100.000, satıcı payı 10.000; hem KDV hem matrah tutmayan girdi kilitler', () => {
  const g = { tevM: '100.000', tevK: '10.000', disi: '0' }; const b = beyan(miz(TEV), 'kdv1', { ay: 1 }, g); assert.deepEqual(b.kilit, []); assert.deepEqual([deger(b, 'm20'), deger(b, 'tevM'), deger(b, 'tevK'), deger(b, 'hes'), deger(b, 'bedel')], [0, 100000, 10000, 10000, 100000]); assert.match(deger(b, 'tevP'), /5\/10 tevkifat, KDV %20/);
  assert.deepEqual(fisler(b), [['KDV mahsup', [['391', 10000, 0], ['360', 0, 10000]]]]); assert.ok(b.capraz.every((c) => c.durum === 'tamam'), JSON.stringify(b.capraz));
  [[{ ...g, tevM: '50.000' }, /satıcı payı en çok 8\.000,00/], [{ ...g, tevK: '20.000' }, /satıcı payı en çok 16\.000,00/], [{ ...g, tevK: '0' }, /tutmuyor/], [{ ...g, tevM: '0', tevK: '0' }, /tutmuyor/], [{ ...g, disi: '5.000' }, /açıklanamayan/]].forEach(([y, re]) => { const x = beyan(miz(TEV), 'kdv1', { ay: 1 }, y); assert.ok(x.kilitli && !x.fisler.length && x.kilit.some((m) => re.test(m)), `${JSON.stringify(y)} ${x.kilit}`); });
});
test('P0-1: bütün tevkifat oranları, tevkifatsız satışla karışık; 391\'deki satıcı payı diğer satışın matrahını şişirmez', () => {
  [2, 3, 4, 5, 7, 9].forEach((t) => { const pay = 20000 * (10 - t) / 10; const m = miz([['120', 'Alıcılar', 1], ['391.01', 'Hesaplanan KDV %20', -(40000 + pay)], ['600', 'Satışlar', -300000]]); assert.ok(beyan(m, 'kdv1').kilitli, `${t}/10`); const b = beyan(m, 'kdv1', {}, { tevM: '100.000', tevK: tl(pay), disi: '0' }); assert.deepEqual(b.kilit, [], `${t}/10`); yakin(deger(b, 'm20'), 200000); yakin(deger(b, 'bedel'), 300000); assert.ok(deger(b, 'tevP').startsWith(`${t}/10`)); });
});
test('P0-1: muavinde tevkifatlı fişler tanınır ve önerilir; tevkifatsız satış, iskonto, iade ve istisna gereksiz soru açmaz', () => {
  const l = [['05.03.2026', '1', '120', 'Alıcılar', 240000, 0], ['05.03.2026', '1', '600', 'Satışlar', 0, 200000], ['05.03.2026', '1', '391.20', 'Hesaplanan KDV %20', 0, 40000], ['09.03.2026', '2', '120', 'Alıcılar', 102000, 0], ['09.03.2026', '2', '600', 'Satışlar', 0, 100000], ['09.03.2026', '2', '391.20', 'Hesaplanan KDV %20', 0, 2000]];
  const b = beyan(muavin(l), 'kdv1', { ay: 3 }); assert.ok(b.kilitli); assert.deepEqual([alan(b, 'tevM').oneri, alan(b, 'tevK').oneri], [100000, 2000]); assert.match(alan(b, 'tevM').ipucu, /1 satış fişi 9\/10/); const d = beyan(muavin(l), 'kdv1', { ay: 3 }, { tevM: '100.000', tevK: '2.000', disi: '0' }); assert.deepEqual(d.kilit, []); yakin(deger(d, 'm20'), 200000);
  const i = beyan(muavin([...l, ['11.03.2026', '3', '120', 'Alıcılar', 96000, 0], ['11.03.2026', '3', '611', 'Satış İskontoları', 20000, 0], ['11.03.2026', '3', '600', 'Satışlar', 0, 100000], ['11.03.2026', '3', '391.20', 'Hesaplanan KDV %20', 0, 16000]]), 'kdv1', { ay: 3 }); assert.deepEqual([alan(i, 'tevM').oneri, alan(i, 'tevK').oneri], [100000, 2000], '%20 iskontolu satış 2/10 tevkifat sanılmaz');
  const yok = (veri, o, g) => { const x = beyan(veri, 'kdv1', o, g); assert.deepEqual(x.kilit, [], x.kilit.join()); assert.equal(alan(x, 'disi'), undefined); }; yok(muavin(l.slice(0, 3)), { ay: 3 });
  yok(miz([['120', 'A', 1], ['391.01', 'Hesaplanan KDV %20', -18000], ['600', 'S', -100000], ['611', 'Satış İskontoları', 10000]])); yok(miz([['120', 'A', 1], ['391.01', 'Hesaplanan KDV %20', -20000], ['600', 'S', -100000], ['610', 'Satıştan İadeler', 5000]])); yok(miz([['120', 'A', 1], ['391.01', 'Hesaplanan KDV %20', -20000], ['600', 'S', -150000]]), {}, { istisna: '50.000', iade: '0' });
});
test('P0-1: kümülatif mizanda ay satışı bilinmiyorsa matrah "satışla sınanmadı" diye işaretlenir; 391 alacak toplamı satışla tutuyorsa uyarı yok', () => {
  const b = beyan(miz(TEV), 'kdv1', { ay: 3 }); assert.ok(b.uyarilar.some((x) => /sınanamadı.*tevkifatlı satış varsa/.test(x))); assert.ok(b.satirlar.some((x) => x.k === 'm20' && /sınanmadı/.test(x.ad)) && b.rehber.some((x) => /sınanmadı/.test(x.satir)));
  assert.ok(beyan(miz(TEV), 'kdv1', { ay: 3 }, { oncekiMatrah: '0' }).kilitli, 'önceki ayların bedeli yazılınca satış sınanır'); assert.deepEqual(beyan(miz(TEV), 'kdv1', { ay: 3 }, { tevM: '100.000' }).kilit, ['Eksik: Kısmi tevkifatlı satışta senin beyan edeceğin KDV'], 'yalnız matrah yazılırsa pay sorulur'); assert.deepEqual([beyan(miz(TEV), 'kdv1', { ay: 3 }, { tevM: '100.000', tevK: '10.000' })].map((x) => [x.kilit, deger(x, 'm20'), deger(x, 'bedel'), x.uyarilar]), [[[], 0, 100000, []]]); const t = beyan(miz([['120', 'A', 1], ['391.01', 'Hesaplanan KDV %20', -20000, 40000, 60000], ['600', 'S', -300000]]), 'kdv1', { ay: 3 }); assert.ok(!t.kilitli && !t.uyarilar.length); yakin(deger(t, 'm20'), 100000);
});
test('P0-1: 391\'de iki KDV oranı varken satıcı payı orana dağıtılır; dağıtım tutmazsa kilit', () => {
  const m = miz([['120', 'A', 1], ['391.20', 'Hesaplanan KDV %20', -35000], ['391.10', 'Hesaplanan KDV %10', -8000], ['600', 'S', -300000]]); const g = { tevM: '90.000', tevK: '7.000', disi: '0' }; const s = beyan(m, 'kdv1', {}, g); assert.ok(s.kilitli && alan(s, 'tevO').eksik); const b = beyan(m, 'kdv1', {}, { ...g, tevO: 'karisik', tevK20: '5.000', tevK10: '2.000' });
  assert.deepEqual(b.kilit, []); assert.deepEqual([deger(b, 'm20'), deger(b, 'm10'), deger(b, 'bedel')], [150000, 60000, 300000]); assert.ok(beyan(m, 'kdv1', {}, { ...g, tevO: 'karisik', tevK20: '5.000', tevK10: '1.000' }).kilitli);
});

/* ================= P0-2: 2027 binek kirası ================= */
const KIRA = { kayitTuru: 'binek_kira', kdv: kdv('60.000,00', '20', '12.000,00'), toplam: '72.000,00' };
test('P0-2: 2027 tarihli binek kirasına 2026 sınırı uygulanmaz; had kesinleşene kadar fiş ve KKEG üretilmez', () => {
  const s = isle({ ...KIRA, tarih: '15.01.2027' }); red(s, 'tarih', /2027 binek araç kira sınırı Resmî Gazete'de henüz kesinleşmedi/); assert.ok(!/46\.000|58\.|YDO/.test(JSON.stringify([s.hatalar, s.uyarilar, s.dayanak])), 'eski ya da tahmini tutar anılmaz'); assert.equal(F.ikinciGerek(s), false, 'yeniden okumak sonucu değiştirmez, istek harcanmaz');
  red(isle({ kayitTuru: 'binek_kira', kdv: kdv('30.000,00', '20', '6.000,00'), toplam: '36.000,00', tarih: '02.01.2027' }), 'tarih', /kesinleşmedi/); red(isle({ ...KIRA, tarih: '15.01.2025' }), 'tarih', /uygulamada yok/); const t = isle({ ...KIRA, tarih: null }); red(t, 'tarih', /Belge tarihi okunamadı/); assert.equal(F.ikinciGerek(t), true);
});
test('P0-2: 31.12.2026 belgesinde 2026 sınırı aynen çalışır; tarih düzeltilince kilit kalkar', () => {
  const s = isle({ ...KIRA, tarih: '31.12.2026' }); denk(s); assert.deepEqual(satir(s), [['1', '770', 46000, 0], ['1', '770', 14000, 0], ['1', '770', 2800, 0], ['1', '191', 9200, 0], ['1', '320', 0, 72000], ['2', '950', 16800, 0], ['2', '951', 0, 16800]]); assert.match(s.dayanak[0], /2026 yılında araç başına aylık 46\.000 TL/);
  const b = F.coz({ belgeVar: true, ...KIRA, tarih: '15.01.2027' }); assert.equal(F.isle(F.duzelt(b, { tarih: '15.12.2026' })).tamam, true);
});

/* ================= P0-3: 2027 damga vergisi ================= */
test('P0-3: 2027 damga vergisi beyannamesi tarife yayımlanana kadar kilitli; 29.115.961,10 TL üst sınırı 2027\'de geçmez', () => {
  const g = { sozlesme: '1.000.000', kira: '0', enBuyuk: 'hayir' }; const b = beyan(null, 'damga', { yil: 2027, ay: 1 }, g); assert.ok(b.kilitli && !b.fisler.length && b.sonuc === null && deger(b, 'ode') === null); assert.ok(b.kilit.some((x) => /2027 tutarı Resmî Gazete'de kesinleşmedi/.test(x))); assert.ok(!/29\.115|29115/.test(JSON.stringify(b)));
  const e = beyan(null, 'damga', { yil: 2026, ay: 12 }, g); assert.deepEqual(e.kilit, []); yakin(e.sonuc.v, 9480); assert.match(alan(e, 'enBuyuk').ipucu, /29\.115\.961,10/);
});
test('P0-3: münferit damgada tarife kâğıdın tarihine göre seçilir', () => {
  const g = (t) => ({ tarih: t, tur: 'sozlesme', tutar: '9.000.000.000' }); const a = beyan(null, 'damgaM', { yil: 2026, ay: 12 }, g('05.01.2027')); assert.ok(a.kilitli && !a.fisler.length && !/29115961|29\.115/.test(JSON.stringify(a)));
  const b = beyan(null, 'damgaM', { yil: 2027, ay: 1 }, g('31.12.2026')); assert.deepEqual(b.kilit, []); yakin(b.sonuc.v, 29115961.10); denkFis(b.fisler);
});

/* ================= P0-4: 2027 uygun üretim kazancı ================= */
const KAR = (n) => miz([['102', 'Bankalar', n], ['600', 'Satışlar', -n - 1000000], ['621', 'STMM', 1000000]]); const KAZ = (o = {}) => ({ donemSonu: 'evet', binek: '0', kkeg: '0', kkegFin: '0', istisna: '0', zarar: '0', indirim: '0', ihracat: '0', uretimK: '0', ilk3: 'hayir', asgIst: '0', stopaj: '0', gecici3: '0', gecici4: '0', onceki: '0', ...o });
test('P0-4: 2027\'de üretim ve zirai üretim kazancına %12,5; kapsam dışı sektör sorusu cevaplanmadan beyanname açılmaz', () => {
  const k = (o, p = {}) => beyan(KAR(1000000), 'kurumlar', { yil: 2027, ay: 12, ...p }, KAZ(o)); const s = k({ uretimK: '1.000.000' }); assert.ok(s.kilitli && alan(s, 'uretimDisi').eksik); assert.match(alan(s, 'uretimDisi').ad, /kıymetli maden rafinerisi, petrol rafinerisi, tütün mamulü üreticisi, alkollü içki üreticisi/); assert.match(alan(s, 'uretimK').ad, /%12,5/);
  const u = k({ uretimK: '1.000.000', uretimDisi: 'hayir' }); assert.deepEqual(u.kilit, []); yakin(deger(u, 'vergi'), 125000); const z = k({ ziraiK: '1.000.000', uretimDisi: 'hayir' }); assert.deepEqual(z.kilit, []); yakin(deger(z, 'vergi'), 125000); const y = k({ ziraiK: '400.000', uretimK: '100.000', uretimDisi: 'hayir' }); yakin(deger(y, 'nor'), 500000 * 0.125 + 500000 * 0.25);
  const d = k({ uretimK: '1.000.000', uretimDisi: 'evet' }); assert.deepEqual(d.kilit, []); yakin(deger(d, 'vergi'), 250000); assert.ok(d.uyarilar.some((x) => /kapsamı dışında/.test(x))); assert.equal(alan(k({}), 'uretimDisi'), undefined, 'üretim kazancı yoksa sorulmaz');
  yakin(deger(beyan(KAR(1000000), 'gecici', { yil: 2027, ay: 3 }, KAZ({ uretimK: '1.000.000', uretimDisi: 'hayir' })), 'nor'), 125000);
});
test('P0-4: 2026 kuralı değişmedi: 1 puan, zirai üretim kapsamda değil', () => { const b = beyan(KAR(1000000), 'kurumlar', { ay: 12 }, KAZ({ uretimK: '1.000.000', ziraiK: '1.000.000' })); assert.deepEqual(b.kilit, []); yakin(deger(b, 'nor'), 240000); assert.deepEqual([alan(b, 'ziraiK'), alan(b, 'uretimDisi')], [undefined, undefined]); assert.match(alan(b, 'uretimK').ad, /1 puan/); });

/* ================= P0-5: sonucu kaydedilmemiş Excel formülü ================= */
const BAS = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'];
async function kitap(satirlar, ayar = (x) => x) { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Mizan'); satirlar.forEach((r) => ws.addRow(r.map((x) => (x && x.f ? { formula: x.f, ...('v' in x ? { result: x.v } : {}) } : x)))); ayar(wb); return new Uint8Array(await wb.xlsx.writeBuffer()); }
const oku = async (u) => (await XY.oku(ExcelJS, u))[0];
test('P0-5: sonucu dosyada olmayan formül 0 sayılmaz; hücre işaretlenir ve mizan kurulmaz', async () => {
  const s = await oku(await kitap([BAS, ['100', 'Kasa', 1000, 0], ['102', 'Bankalar', { f: '400+100' }, 0], ['500', 'Sermaye', 0, 1500]])); assert.equal(s.satirlar[2][2], XY.SONUC_YOK); assert.equal(s.sonucsuz, 1); assert.equal(FIN.hataHucre(XY.SONUC_YOK), true);
  assert.throws(() => M.oku(s.satirlar, 'x.xlsx'), (e) => /1 hücrede formülün sonucu dosyada yok/.test(e.message) && /102 Bankalar › Borç/.test(e.message) && /Excel'de açıp kaydet/.test(e.message));
  const g = await oku(await kitap([['Tarih', 'Fiş No', ...BAS], ['05.01.2026', '1', '100', 'Kasa', { f: 'A1' }, 0], ['05.01.2026', '1', '500', 'S', 0, 5]])); assert.throws(() => M.oku(g.satirlar, 'm'), /100 Kasa › Borç/);
});
test('P0-5: gerçek 0 sonucu, "" döndüren formül ve yalnız toplam satırındaki sonuçsuz formül mizanı engellemez', async () => {
  const s = await oku(await kitap([BAS, ['100', { f: 'IF(1=1,"Kasa","")', v: 'Kasa' }, { f: '500*2', v: 1000 }, { f: '5-5', v: 0 }], ['500', { f: 'IF(1=2,"Sermaye","")', v: '' }, 0, 1000], ['', 'Toplam', { f: 'SUM(C2:C3)' }, { f: 'SUM(D2:D3)' }]])); assert.deepEqual(s.satirlar[1], ['100', 'Kasa', 1000, 0]); assert.equal(s.satirlar[2][1] || '', '', '"" bir sonuçtur'); assert.equal(s.sonucsuz, 2, 'yalnız toplam satırı'); const m = M.oku(s.satirlar, 'x'); assert.deepEqual(m.hesaplar.map((x) => [x.kod, x.bak]), [['100', 1000], ['500', -1000]]);
  const u = await oku(new Uint8Array(fs.readFileSync(path.join(kok, 'test/veri/openpyxl_grafik.xlsx')))); assert.equal(u.satirlar[1][2], 1500.5);
});
test('P0-5: hiç hesaplanmamış dosyada bütün formülleri 0 olan sayfa da sonuçsuz sayılır (XlsxWriter, POI)', async () => {
  const l = [BAS, ['100', 'Kasa', 1000, 0], ['102', 'Bankalar', { f: '400+100', v: 0 }, 0], ['500', 'Sermaye', 0, 1500]]; assert.equal((await oku(await kitap(l, (w) => { w.calcProperties.fullCalcOnLoad = true; }))).satirlar[2][2], XY.SONUC_YOK); assert.equal((await oku(await kitap(l))).satirlar[2][2], 0, 'Excel\'in hesapladığı 0 gerçek sonuçtur');
});
test('P0-5: hata değerleri (#REF!, Türkçe CSV #BAŞV!, ####) de 0 olmaz; denetim bulgu yazar, denge söylemez', async () => {
  const s = await oku(await kitap([BAS, ['100', 'Kasa', 1000, 0], ['102', 'Bankalar', { f: 'X!A1', v: { error: '#REF!' } }, 0], ['500', 'Sermaye', 0, 1000]])); assert.equal(s.satirlar[2][2], '#REF!'); assert.throws(() => M.oku(s.satirlar, 'x'), /#REF!/);
  ['#BAŞV!', '#SAYI/0!', '#########', '#N/A'].forEach((h) => assert.throws(() => M.oku(M.metinOku(`Hesap Kodu;Hesap Adı;Borç;Alacak\n100;Kasa;${h};0\n500;S;0;5`), 'x'), /0 sayılmadı/, h));
  const d = DEN.denetle(s.satirlar, 'x'); assert.deepEqual([d.denk, d.sonucsuz], [null, 1]); assert.ok(d.bulgular.some((x) => x.tip === 'Formül sonucu yok' && x.satir === 3) && !d.bulgular.some((x) => /Borç ≠ Alacak/.test(x.tip))); assert.deepEqual(d.tablolar[2].satirlar[1][3], { v: 'EKSİK', t: 'metin' }); assert.equal(DEN.denetle([BAS, ['100', 'K', 5, 0], ['500', 'S', 0, 5]], 'x').denk, true);
});

/* ================= P0-6: 2 No.lu KDV ödenmeden indirilmez ================= */
const TVF = { kayitTuru: 'gider', kdv: kdv('48.750,00', '20', '9.750,00'), tevkifat: { oran: '9/10', tutar: '8.775,00' }, toplam: '58.500,00', odenecek: '49.725,00' }; const YDH = { kayitTuru: 'yurtdisi_hizmet', paraBirimi: 'USD', kur: '50,00', brut: '1.000,00', toplam: '1.000,00' };
const top = (s, kod, z) => s.satirlar.filter((x) => x.kod === kod).reduce((t, x) => t + x[z], 0);
test('P0-6: ödeme teyidi yokken tevkif edilen KDV 191\'e değil 192\'ye yazılır; satıcıya ödenen pay 191\'de kalır', () => {
  const a = isle(TVF); denk(a); assert.deepEqual([top(a, '191', 'borc'), top(a, '192', 'borc'), top(a, '360', 'alacak')], [975, 8775, 8775]); assert.ok(a.satirlar.some((x) => x.ad === 'Diğer KDV – ödeme bekleyen 2 No.lu KDV')); assert.ok(!a.satirlar.some((x) => x.fis === '3') && a.girdi.some((x) => x.k === 'kdv2Odeme'));
  const b = isle(YDH); denk(b); assert.deepEqual([top(b, '191', 'borc'), top(b, '192', 'borc'), top(b, '360', 'alacak')], [0, 10000, 10000]);
});
test('P0-6: belge bazında ödeme tarihi girilince ayrı fişle 191 (B) / 192 (A); süresinde → belgenin ayı, geç → ödeme günü', () => {
  const o = (t) => { const s = isle(TVF, { kdv2Odeme: t }); denk(s); return s; }; const s = o('25.01.2027'); assert.deepEqual(satir(s).slice(-2), [['3', '191', 8775, 0], ['3', '192', 0, 8775]]); assert.equal(s.fisTarih[3], '2026-12-31'); assert.match(s.satirlar.find((x) => x.fis === '3').not, /25\.01\.2027 tarihinde ödendi; 12\.2026 KDV-1/);
  const g = o('10.03.2027'); assert.equal(g.fisTarih[3], '2027-03-10'); assert.match(g.satirlar.find((x) => x.fis === '3').not, /geç ödendi.*03\.2027 KDV-1/); [['20.12.2026', /en erken 01\.01\.2027/], ['01.07.2027', /ileri bir gün/], ['31.02.2027', /GG\.AA\.YYYY/]].forEach(([t, re]) => { const x = o(t); assert.ok(!x.satirlar.some((y) => y.fis === '3') && x.uyarilar.some((u) => re.test(u)), t); });
  assert.equal(isle({ ...TVF, tarih: '10.11.2026' }, { kdv2Odeme: '28.12.2026' }).fisTarih[3], '2026-12-28', '25.12.2026 cuma: 28\'i geçtir'); assert.equal(isle({ ...TVF, tarih: '10.03.2026' }, { kdv2Odeme: '27.04.2026' }).fisTarih[3], '2026-03-31', '25.04.2026 cumartesi: 27\'si süresindedir');
});
test('P0-6: sektör örneklerinde de 2 No.lu KDV 192\'de bekler', () => { [['bulut', 10000, 0], ['taseron', 1600, 6400]].forEach(([id, bekleyen, pesin]) => { const s = SEK.SEKTORLER.find((x) => x.senaryolar.some((n) => n.id === id)); const n = s.senaryolar.find((x) => x.id === id); const r = SEK.uret(s.id, id, Object.fromEntries(n.alanlar.map(([k, , v]) => [k, v]))); assert.deepEqual([top(r, '192', 'borc'), top(r, '191', 'borc')], [bekleyen, pesin], id); assert.ok(SEK.denge(r.satirlar).denk); }); });

/* ================= P1-1: hesap adları ve 192 ================= */
test('P1-1: KDV mahsubunda 192 "Diğer KDV", 198 "Diğer Çeşitli Dönen Varlıklar" adıyla kapanır; ödenmediyse indirilmez', () => {
  const m = miz([['120', 'Alıcılar', 1], ['191.01', 'İndirilecek KDV %20', 3000], ['192.01', 'Ödeme Şartlı KDV', 9000], ['198.01', 'KDV-2 Takip', 500], ['360.04', 'Sorumlu Sıfatıyla KDV', -9500], ['391.01', 'Hesaplanan KDV %20', -20000], ['600', 'Satış', -100000]]); const b = beyan(m, 'kdv1', {}, { kdv2Odendi: 'evet' }); assert.deepEqual(b.kilit, []);
  assert.deepEqual(b.fisler[0].satirlar.map((x) => [x.kod, x.ad.replace(/ – .*/, ''), x.borc, x.alacak]), [['391', 'Hesaplanan KDV', 20000, 0], ['191', 'İndirilecek KDV', 0, 3000], ['192', 'Diğer KDV', 0, 9000], ['198', 'Diğer Çeşitli Dönen Varlıklar', 0, 500], ['360', 'Ödenecek Vergi ve Fonlar', 0, 7500]]);
  b.fisler.forEach((f) => f.satirlar.forEach((x) => assert.ok(x.ad.startsWith(MUH.tdhpName(x.kod)), `${x.kod} ${x.ad}`))); const h = beyan(m, 'kdv1', {}, { kdv2Odendi: 'hayir' }); yakin(deger(h, 'ode'), 17000); assert.deepEqual(h.fisler[0].satirlar.map((x) => x.kod), ['391', '191', '360']); assert.ok(beyan(m, 'kdv1').kilitli, 'ödeme cevabı olmadan sonuç yok');
  const k = beyan(m, 'kdv2', {}, { kismiM: '0', kismiK: '0', ydM: '47.500' }); assert.deepEqual(k.kilit, []); assert.ok(k.capraz.every((c) => c.durum === 'tamam'), JSON.stringify(k.capraz)); assert.ok(!k.fisler.some((f) => f.satirlar.some((x) => x.kod.startsWith('191'))), '192/198 KDV-1 mahsubunda kapanır, ikinci kez aktarılmaz');
});
test('P1-1: 192\'de ihraç kayıtlı tecil KDV\'si indirilmez, türü belirsiz tutar söylenir; yalın "Diğer KDV" 360 ile eşitse tanınır; alacak bakiye kilitler', () => {
  const m = (l) => miz([['120', 'A', 1], ['191.01', 'İndirilecek KDV', 3000], ['391.01', 'Hesaplanan KDV %20', -20000], ['600', 'S', -100000], ...l]); const t = beyan(m([['192.02', 'Tecil Edilebilir KDV (ihraç kayıtlı)', 4000]]), 'kdv1'); assert.deepEqual([t.kilit, t.uyarilar], [[], []]); yakin(deger(t, 'ode'), 17000);
  const q = beyan(m([['192', 'Diğer KDV', 4000]]), 'kdv1'); assert.ok(q.uyarilar.some((x) => /türü belli olmayan 4\.000,00/.test(x))); yakin(deger(q, 'ode'), 17000); assert.equal(alan(beyan(m([['191.05', 'İndirilecek KDV – 2 No.lu KDV ödendi', 500]]), 'kdv1'), 'kdv2Odendi'), undefined, 'ödemesi teyit edilen hesap yeniden sorulmaz'); { const [once, son] = [[], [['191.05', 'İndirilecek KDV – 2 No.lu KDV ödendi', 500]]].map((l) => beyan(m(l), 'kdv1')); yakin(deger(son, 'i109'), 500); yakin(deger(son, 'i108'), deger(once, 'i108')); yakin(deger(son, 'ode'), deger(once, 'ode') - 500); } [['191.05', 'Sorumlu KDV (ödendiğinde indirilir)'], ['191.05', 'KDV-2 ödendikten sonra indirilecek'], ['191.05', '2 No.lu KDV ödendi mi?'], ['191.05', '2 No.lu KDV ödenmedi'], ['192.05', '2 No.lu KDV ödendi']].forEach(([kod, ad]) => { const x = beyan(m([[kod, ad, 500]]), 'kdv1'); assert.ok(alan(x, 'kdv2Odendi') && x.kilitli, ad); }); assert.ok(alan(beyan(m([['192', 'Diğer KDV', 4000], ['360.04', 'Sorumlu Sıfatıyla KDV', -4000]]), 'kdv1'), 'kdv2Odendi')); assert.ok(beyan(m([['192.01', 'Ödeme Şartlı KDV', -4000]]), 'kdv1').kilit.some((x) => /iki kez|alacak bakiye/.test(x)));
});
test('P1-1: muavinde geç ödenen KDV-2 aktarımı (191 B / 192 A) bir kez indirilir, bu ayın bekleyeni ayrı sorulur', () => {
  const l = [['10.01.2026', '1', '770', 'Gider', 1000, 0], ['10.01.2026', '1', '192', 'Diğer KDV ödeme bekleyen 2 No.lu', 200, 0], ['10.01.2026', '1', '320', 'Satıcı', 0, 1000], ['10.01.2026', '1', '360.04', 'Sorumlu KDV', 0, 200], ['10.03.2026', '2', '191', 'İndirilecek KDV', 200, 0], ['10.03.2026', '2', '192', 'Diğer KDV ödeme bekleyen 2 No.lu', 0, 200], ['12.03.2026', '3', '770', 'Gider', 5000, 0], ['12.03.2026', '3', '192', 'Diğer KDV ödeme bekleyen 2 No.lu', 1000, 0], ['12.03.2026', '3', '320', 'Satıcı', 0, 5000], ['12.03.2026', '3', '360.04', 'Sorumlu KDV', 0, 1000], ['20.03.2026', '4', '120', 'Alıcı', 12000, 0], ['20.03.2026', '4', '600', 'Satış', 0, 10000], ['20.03.2026', '4', '391', 'Hesaplanan KDV %20', 0, 2000]];
  const b = (c) => beyan(muavin(l), 'kdv1', { ay: 3 }, { kdv2Odendi: c }); yakin(deger(b('evet'), 'ind'), 1200); yakin(deger(b('hayir'), 'ind'), 200); assert.ok(b('evet').uyarilar.some((x) => /200,00 TL aktarılmış.*ikinci kez indirme/.test(x)));
});

/* ================= P1-2, P1-3: yansıtma şeridi ve ihraç kayıtlı süre ================= */
const metin = (id) => MUH.blockFullText(id); const blok = (id) => MUH.BLOCKS.find((b) => b.id === id);
test('P1-2: yansıtma 632 (B) / 771 (A), kapanış 771 (B) / 770 (A)', () => { const s = blok('gecici_vergi').strip; assert.match(s, /632 \(B\) \/ 771 \(A\), 771 \(B\) \/ 770 \(A\)/); MUH.BLOCKS.forEach((b) => { const t = [b.strip, ...(b.parts || []).map((p) => p.strip)].join(' '); assert.doesNotMatch(t, /771 \(B\) \/ 632|770 \(B\) \/ 771|771\/632/, b.id); }); assert.ok(s.length <= 125); assert.match(metin('gecici_vergi'), /632 B \/ 771 A, kapanışta 771 B \/ 770 A/); });
test('P1-3: ihraç kayıtlı teslimde süre gün değil: teslimi takip eden ay başından itibaren 3 ay; "90 gün" yakalanır', () => {
  const t = metin('dis_ticaret'); assert.match(t, /teslim tarihini takip eden ay başından itibaren 3 ay/); assert.doesNotMatch(t, /90 gün/); assert.match(t, /24 Mayıs teslimi için son gün 31 Ağustos/); const son = (g) => { const [y, a] = g.split('-').map(Number); return new Date(Date.UTC(y, a + 3, 0)).toISOString().slice(0, 10); }; assert.deepEqual(['2026-05-24', '2026-05-01', '2026-11-30'].map(son), ['2026-08-31', '2026-08-31', '2027-02-28']);
  assert.ok(MUH.findForbidden('İhraç kayıtlı satışta ihracat 90 gün içinde yapılmalıdır.', ['dis_ticaret']).length); assert.equal(MUH.findForbidden('İhraç kayıtlı satışta ihracat, teslimi izleyen ay başından itibaren 3 ay içinde yapılır.', ['dis_ticaret']).length, 0);
});

/* ================= P1-4: yurt dışı hizmet, demirbaş, iadeler ================= */
test('P1-4: yurt dışı hizmette KDV oranı ve gider hesabı seçilir, belgedeki stopaj 360\'a yazılır', () => {
  const s = isle(YDH, { kdvOran: '10', hesap: '760' }); denk(s); assert.deepEqual(satir(s), [['1', '760', 50000, 0], ['1', '192', 5000, 0], ['1', '320', 0, 50000], ['1', '360', 0, 5000]]); const y = isle(YDH, { kdvOran: '0' }); denk(y); assert.deepEqual(satir(y), [['1', '770', 50000, 0], ['1', '320', 0, 50000]]); assert.ok(y.uyarilar.some((x) => /yurt dışında faydalanıldığını/.test(x)) && !/2 numaralı/.test(y.okuma));
  const e = isle({ ...YDH, tarih: '01.03.2023' }); denk(e); assert.equal(top(e, '192', 'borc'), 9000, '10.07.2023 öncesi %18'); const t = isle({ kayitTuru: 'yurtdisi_hizmet', brut: '100.000,00', stopaj: { oran: '20', tutar: '20.000,00' }, toplam: '100.000,00', odenecek: '80.000,00' }); denk(t); assert.deepEqual([top(t, '320', 'alacak'), top(t, '360', 'alacak')], [80000, 40000]);
});
test('P1-4: demirbaşta had birim tutarla, iktisadi ve teknik bütünlük varsa toplamla karşılaştırılır (VUK md. 313)', () => {
  const D = (m, o = {}, s = {}) => isle({ kayitTuru: 'demirbas_alis', kdv: kdv(m, '20', null), ...o }, s); const k = (s) => s.satirlar[0] && s.satirlar[0].kod; assert.ok(D('10.000,00').uyarilar.some((x) => /12\.000 TL\) aşmıyor/.test(x))); assert.equal(k(D('10.000,00', {}, { hesap: '770' })), '770'); red(D('50.000,00', {}, { hesap: '770' }), 'tur', /doğrudan gider yazılamaz: tutar 50\.000,00/);
  red(D('50.000,00', {}, { hesap: '770', adet: 10 }), 'tur', /bütünlük var/); const b = D('50.000,00', {}, { hesap: '770', adet: 10, butun: 'hayir' }); denk(b); assert.equal(k(b), '770'); assert.ok(D('50.000,00', {}, { adet: 10, butun: 'hayir' }).uyarilar.some((x) => /Birim tutar 5\.000,00/.test(x)));
  const y = D('10.000,00', { tarih: '05.01.2027' }); denk(y); assert.equal(k(y), '255'); assert.ok(y.uyarilar.some((x) => /henüz kesinleşmedi/.test(x)) && !y.uyarilar.some((x) => /aşmıyor/.test(x)) && !/12\.000/.test(JSON.stringify([y.uyarilar, y.dayanak]))); red(D('10.000,00', { tarih: '05.01.2027' }, { hesap: '770' }), 'tur', /2027 doğrudan gider sınırı kesinleşmediği/);
});
test('P1-4: alış ve satış iadesinde hesap ve karşı hesap seçilir; tevkifatlı iadede yalnız tevkifat dışı KDV düzelir, KDV-2 doğmaz', () => {
  const A = { kayitTuru: 'alis_iade', kdv: kdv('1.000,00', '20', '200,00'), toplam: '1.200,00' }; const S_ = { ...A, kayitTuru: 'satis_iade' }; const a = isle(A, { hesap: '255', karsi: '102' }); denk(a); assert.deepEqual(satir(a), [['1', '102', 1200, 0], ['1', '255', 0, 1000], ['1', '391', 0, 200]]); assert.deepEqual(Object.keys(isle(A).karsiSecenek).sort(), ['100', '102', '309', '320']);
  const s = isle(S_, { karsi: '108' }); denk(s); assert.deepEqual(satir(s), [['1', '610', 1000, 0], ['1', '191', 200, 0], ['1', '108', 0, 1200]]); assert.equal(isle(S_, { karsi: '320' }).satirlar.at(-1).kod, '120', 'satıcı hesabı müşteri iadesinde seçilemez'); assert.equal(isle(A, { hesap: '600' }).satirlar[1].kod, '153', 'listede olmayan hesap alınmaz');
  const T = { kdv: kdv('20.000,00', '20', '4.000,00'), tevkifat: { oran: '7/10', tutar: '2.800,00' }, toplam: '24.000,00', odenecek: '21.200,00' }; const x = isle({ kayitTuru: 'satis_iade', ...T }); denk(x); assert.deepEqual(satir(x), [['1', '610', 20000, 0], ['1', '191', 1200, 0], ['1', '120', 0, 21200]]); const z = isle({ kayitTuru: 'alis_iade', ...T }); denk(z); assert.deepEqual(satir(z), [['1', '320', 21200, 0], ['1', '153', 0, 20000], ['1', '391', 0, 1200]]); assert.ok(z.dayanak.some((d) => /I\/C-2\.1\.4\.1/.test(d)));
});

/* ================= Arayüz: P1-5 ve kart seçimleri (gerçek betikler, sahte DOM) ================= */
const tik = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
function sayfa(betikler) {
  const h = renderer({ gmKey: 'gm-test' }); const dinle = (e) => { e.olay = {}; e.addEventListener = (k, f) => { (e.olay[k] = e.olay[k] || []).push(f); }; e.ates = (k, ek = {}) => (e.olay[k] || []).forEach((f) => f({ target: e, currentTarget: e, preventDefault() {}, ...ek })); return e; };
  const D = h.context.document; const yap = D.createElement; D.createElement = (t) => dinle(yap(t)); const al = D.getElementById; const gor = new Set(); D.getElementById = (k) => { const e = al(k); if (!gor.has(k)) { gor.add(k); dinle(e); e.selectedOptions = [{ textContent: 'Ocak' }]; } return e; };
  const P = Object.getPrototypeOf(yap('div')); P.append = function (...l) { l.forEach((n) => this.appendChild(typeof n === 'string' ? D.createTextNode(n) : n)); }; Object.assign(h.context, { URLSearchParams }); betikler.forEach((f) => new vm.Script(src(`renderer/${f}.js`), { filename: f }).runInContext(h.context)); return h;
}
const hepsi = (e) => [e, ...e.children.flatMap(hepsi)]; const bul = (e, tag, re) => hepsi(e).find((x) => x.tagName === tag && re.test(x.textContent));
async function beyanSayfa(dosya, ay, yil) {
  const h = sayfa(['finans', 'tr_sektor_yevmiye', 'denetim', 'xlsx_yaz', 'beyanname_motoru', 'beyanname']); const el = (k) => h.context.document.getElementById(k); el('beyanAy').value = String(ay); el('beyanYil').value = String(yil); el('beyanTur').value = 'kurum'; el('beyanKapsam').value = 'kumulatif'; el('beyanSektor').value = 'yazilim';
  const d = el('beyanDosya'); d.files = [{ name: 'mizan.csv', size: 100, arrayBuffer: async () => new TextEncoder().encode(dosya).buffer }]; d.ates('change'); await tik(); return { h, el, kok: el('beyanSonuc') };
}
const CSV = 'Hesap Kodu;Hesap Adı;Borç;Alacak\n120;Alıcılar;110000,00;\n391.01;Hesaplanan KDV %20;;10000,00\n600;Satışlar;;100000,00';
test('P1-5: 2027 seçilince kesinleşen kurallar ile Resmî Gazete\'de bekleyen hadler ayrı tablolarda görünür; bekleyen için rakam yazılmaz', async () => {
  const { kok: k } = await beyanSayfa(CSV, 1, 2027); const kart = hepsi(k).find((x) => x.className === 'st-kart' && /2027 oran ve hadleri/.test(x.textContent)); assert.ok(kart); const [a, b] = ['Kesinleşen 2027 kuralları', 'Resmî Gazete\'de bekleyen 2027 hadleri'].map((t) => hepsi(kart).find((x) => x.tagName === 'details' && x.textContent.startsWith(t))); assert.ok(a && b);
  ['42.966 TL', '36.521,10 TL', '386.694 TL', '%12,5; zirai üretim dahil', '%2,5', '31.01.2027', 'e-Arşiv'].forEach((x) => assert.ok(a.textContent.includes(x), x)); ['Binek araç aylık kira', 'Gelir vergisi tarifesi', 'damga vergisi üst sınırı', 'Harç tarifeleri', 'Asgari ücret desteği'].forEach((x) => assert.ok(b.textContent.includes(x) && !a.textContent.includes(x), x)); assert.doesNotMatch(b.textContent, /46\.000|58\.8|29\.115|12\.000|15\.3/); assert.match(kart.textContent, /planlama tarihleridir; GİB'in özel uzatmasını ayrıca doğrula/);
  const e = await beyanSayfa(CSV, 1, 2026); assert.doesNotMatch(e.kok.textContent, /oran ve hadleri/); assert.doesNotMatch(src('renderer/beyanname.js'), /2026 oranlarıyla/);
});
test('Beyanname ekranı: öneri düğmesi basılmadan alan dolmaz; basınca matrah ve KDV yazılır. Okunamayan dosyanın nedeni panelde kalır', async () => {
  const { h, el, kok: k } = await beyanSayfa(CSV, 1, 2026); const d = () => hepsi(k).filter((x) => x.tagName === 'button' && /^Öneriyi yaz/.test(x.textContent)); assert.deepEqual(d().map((x) => x.textContent), ['Öneriyi yaz: 100.000,00', 'Öneriyi yaz: 10.000,00']); d()[0].ates('click'); h.advance(5); assert.equal(d().length, 1); d()[0].ates('click'); h.advance(5); assert.equal(d().length, 0); assert.match(k.textContent, /5\/10 tevkifat/); assert.match(k.textContent, /Kilitli — 1 eksik/, 'matrah dışı tutar hâlâ sorulur');
  const f = el('beyanDosya'); f.files = [{ name: 'bozuk.csv', size: 9, arrayBuffer: async () => new TextEncoder().encode('Hesap Kodu;Hesap Adı;Borç;Alacak\n100;Kasa;#YOK;0\n500;S;0;5').buffer }]; f.ates('change'); await tik(); assert.match(el('beyanDurum').textContent, /bozuk\.csv okunamadı: 1 hücrede formülün sonucu.*önceki dosyaya ait/);
});
test('Fatura kartı: KDV-2 ödeme tarihi girilince ayrı fiş çizilir; ekrana doldurmaya yalnız belge tarihli fiş gider', async () => {
  const h = sayfa(['finans', 'tr_sektor_yevmiye', 'denetim', 'grafik', 'xlsx_yaz', 'fatura']); const giden = []; h.context.electronAPI = { pencere: true }; h.bridge.invoke = async (k, v) => { giden.push([k, v]); return k === 'belge-yakala' ? { mime: 'image/png', data: 'QUJD' } : {}; }; const D = h.context.document; const sonuc = D.createElement('div');
  h.context.STUDYO_ARAC = { el: (t, c, m) => { const e = D.createElement(t); if (c) e.className = c; if (m !== undefined) e.textContent = m; return e; }, dugme: (m, c, f) => { const b = D.createElement('button'); b.textContent = m; b.addEventListener('click', f); return b; }, kart: (m) => { const k = D.createElement('div'); const u = D.createElement('div'); const b = D.createElement('b'); b.textContent = m; u.appendChild(b); k.appendChild(u); sonuc.appendChild(k); return k; }, rozet: (k, iyi, m) => { const e = D.createElement('div'); e.textContent = m; k.appendChild(e); return e; }, tabloCiz: (t) => { const e = D.createElement('div'); e.textContent = `${t.ad} ${JSON.stringify(t.satirlar)}`; return e; }, gorsel: () => ({ mime: 'image/png', data: 'QUJD' }), mesgul: () => false, ac() {}, hataMetni: String, modeller: () => ['m'], indir: async () => {}, gonder: async () => ({ ok: true, json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ belgeVar: true, tarih: '18.11.2026', ...TVF }) }] } }] } }) };
  Object.assign(h.context, { Image: class { constructor() { this.naturalWidth = 100; this.naturalHeight = 100; } decode() { return Promise.resolve(); } } }); const y = D.createElement; D.createElement = (t) => { const e = y(t); if (t === 'canvas') { e.getContext = () => ({ drawImage() {} }); e.toDataURL = () => 'data:image/png;base64,WA=='; } return e; }; h.context.Date.now = () => Date.UTC(2026, 11, 28); new vm.Script(src('renderer/fatura_akis.js'), { filename: 'fatura_akis' }).runInContext(h.context); await h.context.FATURA_ISLE(); await tik();
  const alanBul = (ad) => hepsi(sonuc).find((x) => x.tagName === 'label' && x.children[0] && x.children[0].textContent.startsWith(ad)).children[1]; assert.doesNotMatch(sonuc.textContent, /indirim fişi/); const t = alanBul('KDV-2 ödeme tarihi'); t.value = '25.12.2026'; t.ates('change'); assert.match(sonuc.textContent, /KDV-2 ödendi: indirim fişi, 30\.11\.2026/); assert.match(sonuc.textContent, /\["191","İndirilecek KDV – 2 No\.lu KDV ödendi",8775,null\]/);
  hepsi(sonuc).find((x) => x.tagName === 'button' && /Göster \/ Doldur/.test(x.textContent)).ates('click'); await tik(); const f = giden.find((x) => x[0] === 'fis-ekran')[1]; assert.equal(f.tarih, '2026-11-18'); assert.deepEqual([...new Set(f.satirlar.map((x) => x.fis))], ['1']); assert.equal(F.fisKilidi(f.satirlar).tamam, true);
});

/* ================= 3) Tarih ve kesinleşme bazlı had tablosu ================= */
const KESIN27 = ['ucret.brut', 'ucret.net', 'sgk.tavan', 'sgk.imalatPuan', 'kv.uretim', 'vuk.earsiv', 'vuk.enflasyon', 'konaklama', 'dhv', 'ibkb.satis'];
const BEKLEYEN27 = ['ucret.destek', 'gv.tarife', 'gv.tarifeUcret', 'binek.kira', 'binek.vergi', 'binek.amortisman', 'binek.amortismanVergili', 'vuk.fatura', 'vuk.demirbas', 'vuk.usulsuzluk', 'harc.tarife', 'kdv.tevkifatAlt', 'kdv.iadeAlt', 'damga.ust', 'dkv', 'viv'];
test('Had tablosu: her kayıt { deger, yil, baslangic, bitis, durum, kaynak } taşır; aralıklar çakışmaz; bekleyen kayıtta rakam yok', () => {
  let n = 0; Object.entries(MUH.HADLER).forEach(([k, h]) => { assert.ok(h.ad && h.birim && h.kayit.length, k); h.kayit.forEach((x, i) => { n++; ['deger', 'yil', 'baslangic', 'bitis', 'durum', 'kaynak'].forEach((a) => assert.ok(a in x, `${k}.${a}`)); assert.ok(['kesin', 'bekliyor'].includes(x.durum) && Object.isFrozen(x), k); assert.match(x.baslangic, /^\d{4}-\d{2}-\d{2}$/); assert.equal(x.yil, Number(x.baslangic.slice(0, 4)), k); assert.ok(x.kaynak.length > 4, k); if (x.durum === 'bekliyor') assert.equal(x.deger, null, `${k}: tahmin yazılmaz`); else assert.ok(x.deger !== null && x.deger !== undefined, k); if (x.bitis) assert.ok(x.bitis > x.baslangic, k); const y = h.kayit[i + 1]; if (y) { const s = new Date(`${x.bitis}T00:00:00Z`); s.setUTCDate(s.getUTCDate() + 1); assert.equal(s.toISOString().slice(0, 10), y.baslangic, `${k}: aralık boşluğu ya da çakışması`); } }); }); assert.ok(n > 60);
  assert.throws(() => MUH.hadBul('yok.boyle', '2026-01-01'), /Tanımsız had/); assert.equal(MUH.hadBul('dhv', '2025-12-31'), null); assert.equal(MUH.hadBul('dhv', '01.01.2027'), null);
});
test('2027 kesinleşen değerler ve 2026 değerleri tarihe göre seçilir', () => {
  const T = [['ucret.brut', 33030, 42966], ['ucret.net', 28075.5, 36521.1], ['sgk.tavan', 297270, 386694], ['sgk.imalatPuan', 5, 5], ['vuk.earsiv', 3000, 0], ['vuk.enflasyon', 'uygulanmıyor', 'uygulanmıyor'], ['dhv', 5, 2.5], ['konaklama', 1, 1], ['ibkb.satis', 35, 35]]; T.forEach(([k, a, b]) => assert.deepEqual([MUH.hadDegeri(k, '2026-12-31'), MUH.hadDegeri(k, '2027-01-01')], [a, b], k)); ['2026-12-31', '2027-01-01'].forEach((t) => { const d = (k) => MUH.hadDegeri(k, t); assert.equal(d('sgk.tavan'), d('ucret.brut') * 9); yakin(d('ucret.net'), d('ucret.brut') * 0.85, 0.005); });
  assert.deepEqual(MUH.hadDegeri('kv.uretim', '2026-12-31'), { puan: 1, zirai: false }); const u = MUH.hadDegeri('kv.uretim', '2027-01-01'); assert.deepEqual([u.oran, u.zirai, u.haric.length], [12.5, true, 4]); assert.match(MUH.hadBul('kv.uretim', '2027-01-01').kaynak, /7582 md\. 8; 7599 md\. 11/); assert.deepEqual(['2027-01-31', '2027-02-01'].map((t) => MUH.hadDegeri('ibkb.satis', t)), [35, null], '31.01.2027 dahil'); assert.deepEqual(['2027-12-31', '2028-01-01'].flatMap((t) => [MUH.hadDegeri('konaklama', t), MUH.hadDegeri('sgk.imalatPuan', t)]), [1, 5, null, null]);
  const d = MUH.hadDurumu(2027); assert.deepEqual([d.kesin.map((x) => x.anahtar).sort(), d.bekliyor.map((x) => x.anahtar).sort()], [[...KESIN27].sort(), [...BEKLEYEN27].sort()]); assert.equal(MUH.hadDurumu(2026).bekliyor.length, 0); const o = MUH.hadBul('ucret.destek', '2027-01-01'); assert.deepEqual([o.durum, o.deger, o.oneri], ['bekliyor', null, 2270], 'öneri destek sayılmaz');
});
test('2026 değerleri korunur: BEYAN görünümü önceki sürümle birebir', () => {
  const ESKI = {"yil":2026,"kdvOran":[20,10,1],"sorumluKdv":20,"kv":25,"kvFinans":30,"kvAsgari":10,"ihracatPuan":5,"uretimPuan":1,"uretimOran2027":12.5,"geciciSahis":15,"gvDiger":[[0,15],[190000,20],[400000,27],[1000000,35],[5300000,40]],"stopajKira":20,"stopajSmk":20,"yillaraSari":5,"binekKkeg":30,"finansmanKkeg":10,"damga":{"sozlesme":9.48,"kira":1.89,"ucret":7.59,"ust":29115961.1},"konaklama":1,"konaklamaBitis":"2027-12-31","turizm":{"konaklama":7.5,"yeme":7.5,"deniz":7.5,"acente":0.75},"bsmv":5,"etv":{"sanayi":1,"diger":5},"stopajKar":15,"kdvHasilat":1.5,"atv":15,"dhv":{"2026":5,"2027":2.5},"oiv":10,"sov":{"bahis":5,"at":7,"diger":10},"dkv":[[17711000,3],[26567000,6],[35425000,10]],"viv":{"dilim":[3000000,7000000,15000000,30000000],"veraset":[1,3,5,7,10],"ivazsiz":[10,15,20,25,30],"cocukEs":2907136,"tekEs":5817845,"ivazsizIstisna":66935}};
  Object.entries(ESKI).forEach(([k, v]) => assert.deepEqual(MUH.BEYAN[k], v, k)); assert.deepEqual(F.HAD, { binekKira: 46000, binekVergi: 1200000, dogrudanGider: 12000, tevkifatAlt: 12000, nakit: 30000 }); assert.deepEqual([FIN.ORAN.asgariDamga, FIN.ORAN.damga, FIN.ORAN.sgkTavan, FIN.ORAN.binekVergisiz, FIN.ORAN.binekVergili], [250.7, 0.00759, 297270, 1380000, 2600000]);
});
test('Bekleyen 2027 haddi hiçbir yerde %27,83 ile tahmin edilmez; kodda tahmini tutar yok', () => {
  const y = MUH.hadDegeri('vuk.ydo', '2026-12-31'); assert.equal(y, 27.83); const t = [46000, 1200000, 1380000, 2600000, 12000, 17000, 29115961.1, 164000, 17711000, 2907136, 66935, 190000, 400000].map((v) => Math.floor(v * (1 + y / 100))); ['tr_muhasebe_2026', 'beyanname_motoru', 'beyanname', 'fatura', 'fatura_akis', 'finans', 'takip', 'hazir'].forEach((f) => { const s = src(`renderer/${f}.js`); t.forEach((v) => [String(v), v.toLocaleString('tr-TR')].forEach((x) => assert.ok(!new RegExp(`(?<![\\d.,])${x.replace(/\./g, '\\.')}(?!\\d)`).test(s), `${f}: ${x}`))); });
  const g = { 'damga.sozlesme': '1.000.000', 'damga.kira': '0', 'damga.enBuyuk': 'hayir', 'dkv.tek': 'evet', 'dkv.deger': '40.000.000', 'dkv.hisse': '100', 'viv.tur': 'cocukEs', 'viv.tarih': '10.03.2027', 'viv.pay': '9.000.000' }; Object.entries(KAZ()).forEach(([k, v]) => { g[`gelir.${k}`] = v; }); g['gelir.bagkur'] = '0';
  const r = M.hazirla(KAR(1000000), { yil: 2027, ay: 12, tur: 'sahis', sektor: 'yazilim' }, g, ['damga', 'dkv', 'viv', 'gelir']); ['damga', 'dkv', 'viv', 'gelir'].forEach((id) => { const b = r.beyan.find((x) => x.id === id); assert.ok(b.kilitli && b.sonuc === null && !b.fisler.length, id); assert.ok(b.kilit.some((x) => /2027 tutarı Resmî Gazete'de kesinleşmedi/.test(x)), id); assert.ok(b.satirlar.some((x) => x.v === null), id); }); assert.doesNotMatch(JSON.stringify(r.beyan), /29115961|17711000|2907136|190000/);
});
test('Oran dönemin ya da olayın tarihinden gelir: DHV, konaklama, veraset; tablo öncesi yıl açık hata verir', () => {
  const o = (id, yil, ay, g) => beyan(null, id, { yil, ay }, g); yakin(o('dhv', 2026, 12, { matrah: '1.000' }).sonuc.v, 50); yakin(o('dhv', 2027, 1, { matrah: '1.000' }).sonuc.v, 25); yakin(o('konaklama', 2027, 12, { matrah: '1.000' }).sonuc.v, 10); assert.ok(o('konaklama', 2028, 1, { matrah: '1.000' }).kilitli); assert.throws(() => M.hazirla(null, { yil: 2025, ay: 12 }, {}, ['damga']), /1\.1\.2026'dan başlar/);
  yakin(o('viv', 2027, 1, { tur: 'cocukEs', tarih: '20.12.2026', pay: '5.907.136' }).sonuc.v, 30000); assert.ok(o('viv', 2026, 12, { tur: 'cocukEs', tarih: '02.01.2027', pay: '5.907.136' }).kilitli); const k = beyan(miz([['120', 'A', 1], ['391', 'Hesaplanan KDV %20', -2000], ['600', 'S', -10000]]), 'kdv1', { yil: 2027 }); assert.deepEqual(k.kilit, [], 'KDV oranı 2027\'de değişmedi'); assert.ok(k.uyarilar.some((x) => /tevkifatı alt sınırı.*KDV iadesi alt sınırı/.test(x)));
  const e = XY.kitap(ExcelJS, M.excelBelge(M.hazirla(null, { yil: 2027, ay: 1 }, {}, ['damga']), XY)).getWorksheet('Had Durumu'); assert.equal(e.rowCount, 1 + KESIN27.length + BEKLEYEN27.length); assert.equal(XY.kitap(ExcelJS, M.excelBelge(M.hazirla(null, { yil: 2026, ay: 1 }, {}, ['damga']), XY)).getWorksheet('Had Durumu'), undefined);
});
test('Stüdyo: 2027 bordro, binek amortismanı ve ihbar vergisi tarife kesinleşmeden hesaplanmaz; kesinleşen asgari ücret bilgisi verilir', () => {
  assert.throws(() => FIN.calistir('bordro', { yil: '2027', brut: '60.000' }), (e) => /2027 ücret tarifesi.*kesinleşmedi/.test(e.message) && /42\.966,00/.test(e.message) && /36\.521,10/.test(e.message) && /386\.694,00/.test(e.message)); assert.throws(() => FIN.calistir('amortisman', { yil: '2027', binek: 'vergisiz', bedel: '2.000.000' }), /2027 binek araç amortisman sınırı/); assert.equal(FIN.calistir('amortisman', { yil: '2027', bedel: '2.000.000' }).ozet[3].v, 0);
  assert.throws(() => FIN.calistir('kidem', { cikis: '2027-03-31', tavan: '90.000' }), /2027 ücret tarifesi/); assert.equal(FIN.calistir('bordro', { brut: '33.030' }).ozet[0].v, 28075.5); assert.equal(FIN.yilOran(2027).gvUcret, null);
});
test('Metin ve tablo aynı sayıları söyler; 2.270 TL yalnız öneridir', () => {
  const b = metin('bordro_detay'); ['42.966 TL', '36.521,10 TL', '386.694 TL', '33.030 TL', '28.075,50 TL'].forEach((x) => assert.ok(b.includes(x), x)); assert.match(b, /2\.270 TL destek yalnızca Komisyonun önerisidir; yasal düzenlemeyle kesinleşir/); const t = src('renderer/tr_muhasebe_2026.js').split('const HADLER')[0].replace(/\\'/g, "'"); [/Dijital Hizmet Vergisi: %5 \(1\.1\.2027'den %2,5\)/, /31\.01\.2027/, /%1 indirimli oran/, /%12,5/, /3\.000 TL kağıt istisnası 31\.12\.2026'da biter/, /2025, 2026 ve 2027 hesap dönemlerinde[^.]*ertelendi/].forEach((re) => assert.ok(re.test(t), String(re))); assert.match(MUH.formatReference(MUH.selectAccountingContext('2027 asgari ücret ne kadar?')), /386\.694/);
  const kv = metin('kurumlar_vergisi'); assert.match(kv, /7582/); assert.match(kv, /zirai/); assert.match(kv, /tütün/); [['Tütün mamulü üreten şirketin kazancı %12,5 oranla vergilendirilir.', 1], ['Petrol rafinerileri %12,5 orandan yararlanır.', 1], ['2026 yılında üretim kazancına %12,5 uygulanır.', 1], ['Üretim kazancına 2027 yılında %12,5 oran uygulanır.', 0], ['Kıymetli maden rafinerileri kapsam dışıdır, %12,5 oran uygulanmaz.', 0]].forEach(([x, n]) => assert.equal(MUH.findForbidden(x, ['kurumlar_vergisi']).length, n, x));
});

/* ================= 4) TFRS / TMS konuları ================= */
const spec = (q) => MUH.selectAccountingContext(q).map((x) => x.spec); const ref = (q) => MUH.formatReference(MUH.selectAccountingContext(q));
test('Canlı cevap: 2027\'nin kesinleşen oranı doğal soruda referansa gelir; kesinleşmeyen tutar sorulunca "tebliğ çıkmadan söylenmez" kuralı eklenir', () => {
  // Üretim kazancında %12,5: soruda "üretim kazancı" kalıbı geçmese de
  ['2027\'de kurumlar vergisi oranı üretimde kaç?', '2027 yılında üretim şirketlerinde kurumlar vergisi oranı kaç olacak?', 'İmalatçı firmalarda kurumlar vergisi oranı ne olacak?', 'Sanayi sicil belgesi olan firmada kurumlar vergisi indirimi var mı?', '2027 kurumlar vergisi oranı kaç?', '2027\'de kurumlar vergisinde ne değişiyor?', '7582 sayılı Kanun ne getirdi?', '7599 sayılı Kanun neyi değiştirdi?', 'What is the corporate tax rate for manufacturers in 2027?', 'What will change in corporate tax in 2027?'].forEach((q) => { const t = ref(q); assert.match(t, /2027 ve sonrası kazançlarda %12,5/, q); assert.match(t, /tütün mamulleri ve alkollü içki üreticileri kapsam dışıdır/, q); });
  ['Kurumlar vergisi oranı kaç?', 'Kurumlar vergisi nasıl hesaplanır?', 'Üretim giderlerini kurumlar vergisinde indirim olarak yazabilir miyiz?', 'Kurumlar vergisi 2027\'de ne zaman ödenir?', 'What is the corporate tax rate in Turkey?'].forEach((q) => assert.doesNotMatch(ref(q), /%12,5/, q));
  // İmalatta 5 puan: teşvik puanları bordro ayrıntısındadır
  ['İmalatta SGK işveren teşviki kaç puan?', 'Üretim firmasında SGK teşviki kaç puan?', '2027\'de SGK teşviki kaç puan?'].forEach((q) => assert.match(ref(q), /imalatta 31\.12\.2027'ye kadar 5 puan/, q));
  // Bekleyen 2027 tutarı: asıl konu önde kalır, kural yanına eklenir
  const KURAL = /tebliğ çıkmadan hesaplanan rakam kesin had gibi söylenmez/; [['2027 gelir vergisi dilimleri belli oldu mu?', 'gelir_vergisi'], ['2027 binek araç kira sınırı kaç TL?', 'binek_gider_kisiti'], ['2027 damga vergisi üst sınırı ne kadar?', 'diger_hesap_vergiler:parts:damga'], ['2027 özel usulsüzlük cezası ne kadar?', 'vergi_uygulama:parts:ceza,hadler'], ['2027 fatura kesme sınırı ne kadar olacak?', 'vergi_uygulama:parts:hadler'], ['2027 harçları ne kadar arttı?', 'vergi_uygulama:parts:hadler']].forEach(([q, ilk]) => { assert.match(ref(q), KURAL, q); assert.equal(spec(q)[0], ilk, q); });
  // Kesinleşen tutarda, tarih sorusunda ve deneyim sorusunda eklenmez
  ['2027 asgari ücret ne kadar?', '2027 SGK tavanı ne kadar?', '2027\'de e-Arşiv sınırı ne olacak?', 'Binek araç kira sınırı ne kadar?', 'Mart 2027 KDV beyannamesi ne zaman?', 'What is the 2027 company car depreciation limit?'].forEach((q) => { assert.ok(ref(q), q); assert.doesNotMatch(ref(q), KURAL, q); });
  ['2027 hedefleriniz neler?', '2027 için maaş tavanınız nedir?', '2027\'de harcadığınız zaman?', 'Üretim firmasında çalıştınız mı?', 'İmalat sektöründe prim sistemi nasıldı?', 'Üretimde kurumsal bir şirkette kaç yıl çalıştınız?', '2027\'de limited şirketi anonime çevirsek ne olur?'].forEach((q) => assert.deepEqual(spec(q), [], q));
});
test('TFRS 18, TMS 10, TFRS 9 + VUK 323, TMS 12 ve TFRS 15: doğru soru doğru konuyu getirir (TR/EN), içerik zorunlu noktaları taşır', () => {
  const T = [['tfrs18', ['TFRS 18 nedir?', 'TFRS 18 ne getiriyor?', 'What is IFRS 18?', 'What are management-defined performance measures?'], [/esas faaliyet, yatırım, finansman/, /finansman ve vergi öncesi kâr/, /yönetimin tanımladığı performans ölçütleri/, /1\.1\.2027/, /TMS 1'in yerini alır/]],
    ['tms10', ['TMS 10 nedir?', 'Raporlama döneminden sonraki olaylar nelerdir?', 'What are events after the reporting period?'], [/Düzeltme gerektiren olay/, /Düzeltme gerektirmeyen olay/, /dipnotta/, /654 B \/ 129 A/, /kâr payı/]],
    ['tfrs9', ['TFRS 9 beklenen kredi zararı nedir?', 'TFRS 9 ile VUK 323 karşılığı arasındaki fark nedir?'], [/12 aylık/, /ömür boyu/, /VUK md\. 323/, /128 Şüpheli Ticari Alacaklar/, /654 Karşılık Giderleri \(B\) \/ 129/, /ertelenmiş vergi varlığı/]],
    ['ertelenmis_vergi', ['Ertelenmiş vergi nasıl hesaplanır?', 'How do you calculate deferred tax?'], [/indirilebilir fark → ertelenmiş vergi varlığı/, /vergilendirilebilir fark → yükümlülük/, /400\.000 × %25 = 100\.000/, /diğer kapsamlı gelir/]],
    ['tfrs15', ['TFRS 15 nedir?', 'Dönem kesimi testi nasıl yapılır?', 'İade yükümlülüğü nedir?', 'What is revenue cut-off?'], [/340 Alınan Sipariş Avansları/, /iade yükümlülüğü/i, /610 \+ 191 \(B\) \/ 120 \(A\)/, /Dönem kesimi/, /181 \(B\) \/ 600 \(A\)/]]];
  T.forEach(([id, sorular, iceren]) => { sorular.forEach((q) => assert.ok(spec(q).some((x) => x.includes(id)), `${q} → ${spec(q)}`)); const m = ref(sorular[0]); iceren.forEach((re) => assert.match(m, re, `${id} ${re}`)); }); assert.deepEqual([1000000 * 0.02, 20000 * 0.25, 400000 * 0.25, 200000 * 0.25], [20000, 5000, 100000, 50000]);
});
test('TFRS konuları blok kurallarına uyar: ≤1000 karakter, 20-125 karakter şerit, zorunlu kodlar TDHP\'de, Türkçe dil', () => {
  const P = blok('denetim_tfrs').parts.filter((p) => ['tfrs18', 'tms10', 'tfrs9'].includes(p.id)); assert.equal(P.length, 3); const L = [...P, blok('ertelenmis_vergi'), blok('tfrs15')]; L.forEach((x) => { const ad = x.id; assert.ok(x.strip.length >= 20 && x.strip.length <= 125, `${ad} ${x.strip.length}`); (x.mustCodes || []).flatMap((c) => c.split('|')).forEach((c) => assert.ok(MUH.tdhpName(c), `${ad} ${c}`)); assert.doesNotMatch([x.strip, x.text || '', ...(x.steps || [])].join(' '), /\b(revenue|deferred|cut-?off|expected credit|operating profit|event)\b/i, ad); });
  ['TFRS 18 nedir?', 'TMS 10 nedir?', 'TFRS 9 beklenen kredi zararı nedir?', 'Ertelenmiş vergi nedir?', 'TFRS 15 nedir?'].forEach((q) => assert.ok(ref(q).split('\n')[0].length <= 1000, `${q} ${ref(q).length}`));
});
test('TFRS konuları İK ve deneyim sorularına sızmaz', () => {
  ['Fazla mesai yapar mısınız?', 'Fazla mesai yapabilir misiniz?', 'Can you work overtime?', 'Do you mind working overtime?'].forEach((q) => { assert.deepEqual(spec(q), [], q); assert.equal(MUH.isTechnicalQuestion(q), false, q); }); assert.deepEqual(spec('Fazla mesai nasıl hesaplanır?'), ['bordro_detay:parts:fazla_mesai']); // İK sorusuna bordro mevzuatı gitmez
  ['Performansınızı hangi ölçütlerle değerlendirirsiniz?', 'Yönetim performans hedeflerini nasıl belirlerdi?', 'Yönetime sunum yaptınız mı?', 'Yönetimin tanımladığı hedeflere nasıl ulaştınız?', 'Beklenmedik bir olay karşısında ne yaptınız?', 'Bu işten sonraki hedefiniz ne?', 'Mülakattan sonraki süreç nasıl olacak?', 'Hata yaptığınızda nasıl düzeltirsiniz?', 'Beklentileriniz neler?', '2027 için planlarınız neler?', 'Maaş avansı ister misiniz?', 'Son teslim tarihini kaçırdığınız oldu mu?', 'What performance measures did your manager use?', 'How does management define success?', 'What happens after the reporting period in your team?', 'What did you do when a customer went bankrupt?', 'Do you postpone tasks?', 'How do you present financial results to management?', 'Have you ever missed a deadline?'].forEach((q) => assert.deepEqual(spec(q), [], q));
});

/* ================= 5) 2027 takvimi ================= */
test('2027 beyan günleri bağımsız hesapla aynı; kart planlama notunu taşır, canlı isteme eklenmez', () => {
  const T = new Set(['01-01', '03-09', '03-10', '03-11', '04-23', '05-01', '05-16', '05-17', '05-18', '05-19', '07-15', '08-30', '10-29'].map((x) => `2027-${x}`)); const kay = (y, a, g) => { const son = new Date(Date.UTC(y, a, 0)).getUTCDate(); let d = new Date(Date.UTC(y, a - 1, Math.min(g, son))); while ([0, 6].includes(d.getUTCDay()) || T.has(d.toISOString().slice(0, 10))) d = new Date(d.getTime() + 86400000); return d.toISOString().slice(0, 10); };
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']; const D = (q) => HES.deadlineFor(q, new Date('2026-12-26T12:00:00+03:00')); let n = 0; const GUN = { kdv1: 28, kdv2: 25, kdv2b: 25, kdv3: 28, kdv4: 28, muhsgk: 26, muhsgk2: 26, karpayi: 26, damga: 26, konaklama: 26, bsmv: 15, oiv: 15, kkdf: 15, otv2: 15, otv3: 15, otv4: 15, sov: 20, etv: 20, dhv: 31, turizm: 31 };
  for (let i = 0; i < 12; i++) { const [y, a] = i ? [2027, i] : [2026, 12]; [['KDV-1', 28], ['KDV-2', 25], ['MUHSGK', 26]].forEach(([ad, g]) => { const d = D(`${AY[a - 1]} ${y} ${ad} son günü ne zaman?`); assert.equal(d.final, kay(2027, i + 1, g), `${AY[a - 1]} ${ad}`); assert.ok(d.card.includes('Planlama tarihidir; GİB özel uzatmasını ayrıca doğrula') && !/Planlama tarihi/.test(d.prompt)); n++; }); const r = M.hazirla(null, { yil: y, ay: a }, {}, Object.keys(GUN)); Object.entries(GUN).forEach(([id, g]) => { assert.equal(r.beyan.find((b) => b.id === id).sure.son, kay(2027, i + 1, g), `${id} ${y}-${a}`); n++; }); }
  [['2026 4. dönem', 2], ['2027 1. dönem', 5], ['2027 2. dönem', 8], ['2027 3. dönem', 11]].forEach(([d, a]) => { assert.equal(D(`${d} geçici vergi son günü ne zaman?`).final, kay(2027, a, 17), d); n++; }); assert.ok(n >= 88, String(n)); assert.doesNotMatch(D('Mart 2026 KDV-1 son günü ne zaman?').card, /Planlama tarihi/); assert.match(HES.deadlineFor('When is the February 2027 VAT return due?', new Date(), true).card, /Planning date; check separately/);
  const c = src('renderer/hesap.js'); assert.match(c, /VUK md\. 18'e göre hesaplanmış PLANLAMA tarihleridir/); assert.match(c, /özel uzatmalar burada yoktur/);
});

/* ================= Bütünlük ================= */
test('Yeni kod güvenlik ve paket kurallarına uyar; test listesine bağlıdır', () => {
  ['beyanname_motoru', 'beyanname', 'fatura', 'fatura_akis', 'xlsx_yaz', 'finans', 'denetim', 'hesap', 'tr_muhasebe_2026', 'studyo'].forEach((f) => assert.doesNotMatch(src(`renderer/${f}.js`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|new Worker/, f)); assert.doesNotMatch(src('index.html'), /\son\w+="/);
  const p = JSON.parse(src('package.json')); assert.deepEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']); assert.match(p.scripts.posttest, /node test\/muhasebe2027\.test\.js/); ['renderer/fatura.js', 'renderer/finans.js', 'renderer/beyanname_motoru.js', 'renderer/hesap.js'].forEach((f) => { const h = src('index.html'); assert.ok(h.indexOf('renderer/tr_muhasebe_2026.js') < h.indexOf(f), f); });
});
