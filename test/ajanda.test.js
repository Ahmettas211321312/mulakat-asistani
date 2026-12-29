'use strict';
// Ajanda ve takvim aktarımı (renderer/ajanda.js): tek zaman çizgisi, iCalendar (.ics) üretimi, kayıt kanalı ve ekran. Ağ ve gerçek pencere yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const A = require('../renderer/ajanda.js'); const T = require('../renderer/vergi_takvimi.js'); const K = require('../renderer/mukellef.js'); const S = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const an = Date.parse('2026-12-29T09:00:00+03:00');
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const GENEL = T.tumu(an, { mukellef: 'kurum', berat: 'ay' }, {}).filter((k) => k.kalan >= 0);
const KAYA = { id: 'm1', ad: 'Kaya Tekstil A.Ş.', tur: 'kurum', berat: 'ay', bas: '2026-11-01' }; const DEMIR = { id: 'm2', ad: 'Demir Büfe', tur: 'sahis', berat: 'ay', yuk: ['kdv1', 'muhsgk'], bas: '2026-11-01' };
const mukGirdi = (l, durum = {}, gun = 60) => l.map((m) => ({ m, kalemler: K.kalemler(m, durum, an, {}, { geri: 0, ileri: gun }) }));
const baytlar = (s) => Buffer.byteLength(s, 'utf8');

/* ================= 1) Zaman çizgisi ================= */
test('Genel takvim: son günler vergi takvimi motorundan aynen gelir; ufuk süzer, sıra tarihe göredir, tarih burada hesaplanmaz', () => {
  const r = A.topla({ genel: GENEL }, { an, ayar: { gun: 60 } }); assert.deepEqual([r.bugun, r.ufuk, r.kaynak, r.gecikmis], ['2026-12-29', '2027-02-27', 'genel', 0]); assert.ok(r.kalemler.length >= 8);
  r.kalemler.forEach((x) => { const k = GENEL.find((y) => `v:${y.id}:${y.son}` === x.id); assert.ok(k && k.son === x.tarih && x.baslik === `${k.ad} · ${k.donem}` && x.kalan === k.kalan, x.id); assert.ok(x.tarih >= r.bugun && x.tarih <= r.ufuk); });
  assert.deepEqual(r.kalemler.map((x) => x.tarih), [...r.kalemler.map((x) => x.tarih)].sort(), 'tarih sırası'); assert.equal(r.say.vergi, r.kalemler.length); assert.equal(r.hafta, r.kalemler.filter((x) => x.kalan <= 7).length);
  assert.equal(A.topla({ genel: GENEL }, { an, ayar: { gun: 30 } }).kalemler.length, GENEL.filter((k) => k.kalan <= 30).length); assert.ok(A.topla({ genel: GENEL }, { an, ayar: { gun: 90 } }).kalemler.length > r.kalemler.length);
  assert.equal(A.topla({ genel: GENEL }, { an, ayar: { vergi: false } }).kalemler.length, 0); assert.deepEqual(A.topla({}, { an }).kalemler, []); assert.deepEqual(A.topla(null, { an }).say, { vergi: 0, basvuru: 0, nakit: 0 });
  // Tatil kaydırması ve süre uzatımı ayrıntıda görünür; uzatılan gün motorun verdiği gündür
  const kayan = GENEL.find((k) => k.kaydi && !k.uzatma && k.kalan <= 60); if (kayan) assert.match(r.kalemler.find((x) => x.id === `v:${kayan.id}:${kayan.son}`).ayrinti, /tatil nedeniyle kaydı \(VUK md\. 18\)/);
  const hedef = GENEL.find((k) => k.tur === 'kdv1' && k.kalan > 5); const uz = { [hedef.id]: { tarih: T.ek(hedef.son, 3), not: 'Sirküler 1', ts: 1 } }; const u = T.tumu(an, { mukellef: 'kurum', berat: 'ay' }, uz).find((k) => k.id === hedef.id);
  const ur = A.topla({ genel: T.tumu(an, { mukellef: 'kurum', berat: 'ay' }, uz).filter((k) => k.kalan >= 0) }, { an }).kalemler.find((x) => x.id === `v:${u.id}:${u.son}`); assert.ok(ur && ur.tarih === u.son && /Süre uzatımı: Sirküler 1/.test(ur.ayrinti));
});
test('Mükellef kaynağı: aynı beyan ve aynı gün tek satırdır, bekleyen şirketler ayrıntıda; verilen kalem düşer; gecikmiş kalem takvime yazılmaz', () => {
  const r = A.topla({ genel: GENEL, mukellefler: mukGirdi([KAYA, DEMIR]), gecikmis: 7 }, { an }); assert.deepEqual([r.kaynak, r.gecikmis], ['mukellef', 7]);
  const kdv1 = r.kalemler.find((x) => /^KDV-1 · Aralık 2026$/.test(x.baslik)); assert.ok(kdv1); assert.equal(kdv1.ayrinti, 'Bekleyen: Demir Büfe, Kaya Tekstil A.Ş.', 'iki şirket tek satırda, ada göre sıralı'); assert.equal(r.kalemler.filter((x) => x.baslik === kdv1.baslik).length, 1);
  const kdv2 = r.kalemler.find((x) => /^KDV-2 · Aralık 2026$/.test(x.baslik)); assert.equal(kdv2.ayrinti, 'Bekleyen: Kaya Tekstil A.Ş.', 'yükümlülüğü olmayan şirket yazılmaz'); assert.ok(r.kalemler.every((x) => x.tarih >= r.bugun), 'geçmiş gün yok');
  // Beratta kurum 14'ünde, şahıs 10'unda: aynı dönem iki ayrı gün → iki satır
  const berat = r.kalemler.filter((x) => /^e-Defter beratı · Eylül 2026$/.test(x.baslik)); assert.deepEqual(berat.map((x) => [x.tarih.slice(8), x.ayrinti.replace(/ Tatil.*$/, '')]), [['11', 'Bekleyen: Demir Büfe'], ['14', 'Bekleyen: Kaya Tekstil A.Ş.']]);
  const anahtar = (m, k) => K.anahtar(m.id, k); const kd = GENEL.find((k) => k.tur === 'kdv1' && k.donem === 'Aralık 2026'); const verildi = A.topla({ mukellefler: mukGirdi([KAYA, DEMIR], { [anahtar(KAYA, kd.id)]: { d: 'verildi', ts: 1 }, [anahtar(DEMIR, kd.id)]: { d: 'odendi', ts: 1 } }) }, { an });
  assert.ok(!verildi.kalemler.some((x) => x.baslik === 'KDV-1 · Aralık 2026'), 'herkes verdiyse satır kalmaz'); const biri = A.topla({ mukellefler: mukGirdi([KAYA, DEMIR], { [anahtar(KAYA, kd.id)]: { d: 'verildi', ts: 1 } }) }, { an }).kalemler.find((x) => x.baslik === 'KDV-1 · Aralık 2026'); assert.equal(biri.ayrinti, 'Bekleyen: Demir Büfe');
  assert.equal(A.topla({ mukellefler: mukGirdi([KAYA]), gecikmis: 3 }, { an, ayar: { vergi: false } }).gecikmis, 0, 'vergi kapalıyken gecikmiş sayısı da gösterilmez');
  // Pano penceresi değişmedi: ajandanın ufku ayrı parametredir
  assert.ok(K.kalemler(KAYA, {}, an, {}).every((k) => k.kalan >= -K.GERI && k.kalan <= K.ILERI)); assert.ok(K.kalemler(KAYA, {}, an, {}, { geri: 0, ileri: 90 }).some((k) => k.kalan > K.ILERI)); assert.ok(K.kalemler(KAYA, {}, an, {}, { geri: 0, ileri: 90 }).every((k) => k.kalan >= 0));
});
test('Başvuru tarihleri ve nakit açığı: Ret ve geçmiş tarih girmez; aşama adı başlıkta; açık yalnız ufuk içindeyse ve eksi tutarlıysa yazılır', () => {
  const bv = [{ id: 'p1', sirket: 'Kaya Tekstil', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: '2027-01-05' }, { id: 'p2', sirket: 'Ret A.Ş.', asama: 'ret', tarih: '2027-01-06' }, { id: 'p3', sirket: 'Eski Ltd', asama: 'ik', tarih: '2026-12-01' }, { id: 'p4', sirket: 'Uzak A.Ş.', asama: 'teklif', tarih: '2027-06-01' }, { id: 'kötü id', sirket: 'X', asama: 'ik', tarih: '2027-01-07' }, { id: 'p6', sirket: 'Bugün Ltd', asama: 'uydurma', tarih: '2026-12-29' }];
  const r = A.topla({ basvurular: bv, nakit: [{ anahtar: 'genel', ad: 'Genel', ilk: { tarih: '2027-01-05', tutar: -110000 } }, { anahtar: 'm1', ad: 'Kaya Tekstil', ilk: { tarih: '2027-01-20', tutar: -5000.5 } }, { anahtar: 'm2', ad: 'Artıda', ilk: null }, { anahtar: 'm3', ad: 'Uzak', ilk: { tarih: '2027-09-01', tutar: -1 } }, { anahtar: 'm4', ad: 'Artı', ilk: { tarih: '2027-01-08', tutar: 10 } }] }, { an });
  assert.deepEqual(r.kalemler.map((x) => [x.tarih, x.tur, x.baslik, x.ayrinti, x.kalan]), [['2026-12-29', 'basvuru', 'Başvuru: Bugün Ltd', '', 0], ['2027-01-05', 'basvuru', 'Teknik görüşme: Kaya Tekstil', 'Muhasebe Uzmanı', 7], ['2027-01-05', 'nakit', 'Nakit açığı', 'Nakit planına göre kasa bu tarihte 110.000,00 TL eksiye düşüyor.', 7], ['2027-01-20', 'nakit', 'Nakit açığı (Kaya Tekstil)', 'Nakit planına göre kasa bu tarihte 5.000,50 TL eksiye düşüyor.', 22]]);
  assert.deepEqual(r.say, { vergi: 0, basvuru: 2, nakit: 2 }); assert.equal(r.hafta, 3); assert.equal(A.kalanMetin(r.kalemler[0]), 'Bugün'); assert.equal(A.kalanMetin({ kalan: 1 }), 'Yarın'); assert.equal(A.kalanMetin({ kalan: 9 }), '9 gün'); assert.equal(A.gunAdi('2027-01-05'), 'Sal');
  assert.equal(A.topla({ basvurular: bv }, { an, ayar: { basvuru: false } }).kalemler.length, 0); assert.deepEqual(A.gunler(r).map((g) => [g.tarih, g.kalemler.length]), [['2026-12-29', 1], ['2027-01-05', 2], ['2027-01-20', 1]]);
  assert.deepEqual(A.metin(r).split('\r\n').slice(0, 4), ['Ajanda: 29.12.2026 – 27.02.2027', '29.12.2026 Sal', '  • [Görüşme] Başvuru: Bugün Ltd', '05.01.2027 Sal']); assert.equal(A.metin(A.topla({}, { an })), '');
  assert.deepEqual(A.ayarTemiz({ gun: 45, vergi: 0, hatirlat: 'uydurma' }), { gun: 60, vergi: true, basvuru: true, nakit: true, hatirlat: 'gun1' }); assert.deepEqual(A.ayarTemiz({ gun: 90, nakit: false, hatirlat: 'yok' }), { gun: 90, vergi: true, basvuru: true, nakit: false, hatirlat: 'yok' });
});

/* ================= 2) iCalendar ================= */
test('ics: RFC 5545 biçimi, tam gün olay, ertesi gün biten aralık (ay ve yıl sonu dahil), sabit ve temiz UID, CRLF satır sonu', () => {
  const k = [{ id: 'v:kdv1:2026-12:2027-01-26', tarih: '2027-01-26', baslik: 'KDV-1 · Aralık 2026', ayrinti: 'Bekleyen: Kaya Tekstil A.Ş.', tur: 'vergi' }, { id: 'b:p1', tarih: '2026-12-31', baslik: 'Teknik görüşme: Kaya', ayrinti: '', tur: 'basvuru' }, { id: 'n:genel', tarih: '2027-02-28', baslik: 'Nakit açığı', ayrinti: 'x', tur: 'nakit' }];
  const c = A.ics(k, { an, hatirlat: 'yok' }); assert.equal(c.adet, 3); const s = c.metin.split('\r\n'); assert.ok(c.metin.endsWith('END:VCALENDAR\r\n')); assert.ok(!/[^\r]\n/.test(c.metin), 'yalın \\n yok');
  assert.deepEqual(s.slice(0, 6), ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Copilot PRO//Ajanda//TR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Copilot PRO Ajanda']);
  assert.deepEqual(s.slice(6, 16), ['BEGIN:VEVENT', 'UID:v:kdv1:2026-12:2027-01-26@copilotpro.local', 'DTSTAMP:20261229T060000Z', 'DTSTART;VALUE=DATE:20270126', 'DTEND;VALUE=DATE:20270127', 'SUMMARY:KDV-1 · Aralık 2026', 'DESCRIPTION:Bekleyen: Kaya Tekstil A.Ş.', 'CATEGORIES:Vergi', 'TRANSP:TRANSPARENT', 'END:VEVENT']);
  assert.ok(c.metin.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'), 'yıl sonu'); assert.ok(c.metin.includes('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301'), 'şubat sonu'); assert.ok(!c.metin.includes('DESCRIPTION:\r\n'), 'boş açıklama yazılmaz'); assert.ok(!c.metin.includes('VALARM'));
  assert.equal(c.metin.split('BEGIN:VEVENT').length - 1, 3); assert.equal(c.metin.split('END:VEVENT').length - 1, 3); assert.match(c.metin, /CATEGORIES:Görüşme/); assert.match(c.metin, /CATEGORIES:Nakit/);
  // Aynı kalemler → aynı UID (yeniden içe aktarınca takvim olayı tanır); zaman damgası dışında dosya aynıdır
  const d = A.ics(k, { an: an + 86400000, hatirlat: 'yok' }).metin; assert.equal(d.replace(/DTSTAMP:\S+/g, ''), c.metin.replace(/DTSTAMP:\S+/g, ''));
  const kirli = A.ics([{ id: 'a b/ç"<>\r\nUID:sahte', tarih: '2027-01-05', baslik: 'X', tur: 'vergi' }, { id: 'a b/ç"<>\r\nUID:sahte', tarih: '2027-01-06', baslik: 'Aynı kimlik', tur: 'vergi' }, { id: '', tarih: '2027-01-07', baslik: 'Kimliksiz', tur: 'zz' }], { an }); assert.equal(kirli.adet, 2, 'aynı kimlik bir kez yazılır');
  assert.match(kirli.metin, /UID:a-b-{7}UID:sahte@copilotpro\.local\r\n/); assert.equal(kirli.metin.split('\r\nUID:').length - 1, 2, 'kimlikteki satır sonu yeni alan açamaz'); assert.match(kirli.metin, /UID:kalem@copilotpro\.local/); assert.match(kirli.metin, /CATEGORIES:Copilot PRO/);
});
test('ics: metin kaçışlanır, satırlar 75 bayttan katlanır ve çok baytlı harf bölünmez; hatırlatma seçeneği tetikleyicilere çevrilir; boş takvim yazılmaz', () => {
  const uzun = 'Şirket ünvanı çok uzun, içinde; noktalı virgül \\ ters bölü ve ğüşiöçİ harfleri olan bir açıklama '.repeat(4).trim();
  const c = A.ics([{ id: 'x', tarih: '2027-01-05', baslik: 'Başlık; virgül, ters \\ bölü\nyeni satır', ayrinti: uzun, tur: 'vergi' }], { an, hatirlat: 'gun137' }).metin; const s = c.split('\r\n');
  assert.ok(s.every((x) => baytlar(x) <= 75), `en uzun satır ${Math.max(...s.map(baytlar))} bayt`); assert.ok(s.some((x) => x.startsWith(' ')), 'katlanan satır boşlukla sürer'); const acik = c.replace(/\r\n /g, '');
  assert.ok(acik.includes('SUMMARY:Başlık\\; virgül\\, ters \\\\ bölü yeni satır'), 'başlık tek satıra iner, özel karakterler kaçışlanır'); assert.ok(acik.includes(`DESCRIPTION:${uzun.slice(0, 600).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')}`), 'katlanan metin birleşince aynen geri gelir');
  assert.ok(Buffer.from(c, 'utf8').toString('utf8') === c && !c.includes('\uFFFD')); assert.equal(A.katla('a'.repeat(75)), 'a'.repeat(75)); assert.equal(A.katla('a'.repeat(76)), `${'a'.repeat(75)}\r\n a`); assert.equal(A.katla(`${'a'.repeat(74)}ş`), `${'a'.repeat(74)}\r\n ş`, '2 baytlık harf 75. bayta sığmaz, bölünmez');
  assert.deepEqual([...c.matchAll(/TRIGGER:(\S+)/g)].map((m) => m[1]), ['-PT15H', '-P2DT15H', '-P6DT15H'], '1, 3 ve 7 gün önce 09:00'); assert.deepEqual([0, 1, 3, 7].map(A.tetik), ['PT9H', '-PT15H', '-P2DT15H', '-P6DT15H']);
  assert.equal(c.split('BEGIN:VALARM').length - 1, 3); assert.match(c, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Başlık/); assert.equal(A.ics([{ id: 'x', tarih: '2027-01-05', baslik: 'B' }], { an, hatirlat: 'gun0' }).metin.match(/TRIGGER:(\S+)/)[1], 'PT9H'); assert.ok(!A.ics([{ id: 'x', tarih: '2027-01-05', baslik: 'B' }], { an, hatirlat: 'uydurma' }).metin.includes('VALARM'));
  assert.throws(() => A.ics([], { an }), /aktarılacak tarih yok/); assert.throws(() => A.ics([{ id: 'x', tarih: '2027-02-30', baslik: 'B' }, { id: 'y', tarih: '2027-01-05', baslik: '  ' }], { an }), /aktarılacak tarih yok/);
  const cok = Array.from({ length: A.EN_COK + 50 }, (_, i) => ({ id: `k${i}`, tarih: '2027-01-05', baslik: `K${i}` })); assert.equal(A.ics(cok, { an }).adet, A.EN_COK);
});
test('Kayıt kanalı: masaüstü yalnız geçerli iCalendar metnini .ics olarak yazar; telefon text/calendar olarak indirir; PNG ve CSV yolu değişmedi', () => {
  const m = src('index.js'); const i = m.indexOf("safeHandle('studio-save'"); const govde = m.slice(i, m.indexOf('\n});', i)); assert.match(govde, /if \(o\.tur === 'csv'\) return masaustuneYaz\(o\.ad, 'csv', o\.data\);/); assert.match(govde, /b\.readUInt32BE\(0\) !== 0x89504e47/);
  const re = /if \(o\.tur === 'ics'\) \{ if \(o\.data\.length > 2 \* 1024 \* 1024 \|\| !(\/.+\/)\.test\(o\.data\)\) throw new Error\('Takvim dosyası geçersiz\.'\); return masaustuneYaz\(o\.ad, 'ics', o\.data\); \}/.exec(govde); assert.ok(re, 'ics dalı');
  const denetim = new RegExp(re[1].slice(1, -1)); const iyi = A.ics([{ id: 'x', tarih: '2027-01-05', baslik: 'B' }], { an }).metin; assert.ok(denetim.test(iyi)); for (const kotu of ['<script>alert(1)</script>', 'BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n', iyi.replace('VERSION:2.0', 'VERSION:9'), `${iyi}fazla`, `MZ${iyi}`, '']) assert.ok(!denetim.test(kotu), kotu.slice(0, 30));
  assert.match(src('pwa/kopru.js'), /o\.tur === 'ics' \? download\(studyoAd\(o\.ad, 'ics'\), o\.data, 'text\/calendar;charset=utf-8'\)/); assert.ok(src('preload.js').includes("'studio-save'"));
});

/* ================= 3) Ekran ================= */
test('Ajanda ekranı: tarihleri gün gün gösterir, .ics kayıt kanalına gider, panoya kopyalanır; tercih cihazda saklanır (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, invoke: { 'studio-save': () => 'CopilotPRO Ajanda.ics' }, seed: { basvurular: [{ id: 'p1', sirket: 'Kaya Tekstil', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: '2027-01-05', ts: 1 }, { id: 'p2', sirket: 'Ret A.Ş.', asama: 'ret', tarih: '2027-01-06', ts: 1 }] } });
    assert.ok(h.run("MODUL.ac('mevzuat','ajanda')")); const k = h.el('bolum_ajanda'); assert.equal(h.el('alt_ajanda').textContent, 'Ajanda'); assert.match(k.textContent, /kaynak: Vergi Takvimi sekmesindeki genel ayar/); assert.match(k.textContent, /Teknik görüşme: Kaya Tekstil/); assert.ok(!k.textContent.includes('Ret A.Ş.'));
    assert.ok(k.querySelectorAll('.aj-gun').length >= 5); assert.ok(k.querySelectorAll('.aj-vergi').length >= 5 && k.querySelectorAll('.aj-basvuru').length === 1); const ozet = h.run('AJANDA_OZET()'); assert.equal(k.querySelectorAll('.aj-kalem').length, ozet.kalemler.length);
    h.dugme(k, 'Takvim Dosyası (.ics)').click(); await h.tik(); await h.tik(); const c = h.cagri.filter((x) => x[0] === 'studio-save').at(-1)[1]; assert.deepEqual([c.tur, c.ad], ['ics', 'Ajanda'], 'tarih ve saat dosya adına kayıt kanalında eklenir'); assert.ok(c.data.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && c.data.endsWith('END:VCALENDAR\r\n'));
    assert.equal(c.data.split('BEGIN:VEVENT').length - 1, ozet.kalemler.length); assert.match(c.data, /SUMMARY:Teknik görüşme: Kaya Tekstil\r\nDESCRIPTION:Muhasebe Uzmanı/); assert.match(c.data, /TRIGGER:-PT15H/, 'varsayılan: 1 gün önce'); assert.match(h.toast(), mobil ? /İndirilenler’e kaydedildi: CopilotPRO Ajanda\.ics/ : /Masaüstüne kaydedildi: CopilotPRO Ajanda\.ics/);
    h.dugme(k, 'Ajandayı Kopyala').click(); assert.match(h.giden('clipboard-write').at(-1)[1], /^Ajanda: \d\d\.\d\d\.\d{4} – /); assert.match(h.toast(), /panoya kopyalandı/);
    // Tercihler: ufuk, hatırlatma ve kaynak kutuları saklanır; kapatılan kaynak listeden ve dosyadan düşer
    const alan = (ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select'); const sec = (e, v) => { e.value = v; e.ates('change'); h.ilerlet(5); };
    sec(alan('Takvim hatırlatması'), 'gun13'); assert.equal(h.db.ajandaAyar.hatirlat, 'gun13'); sec(alan('Ufuk'), '30'); assert.equal(h.db.ajandaAyar.gun, 30); assert.ok(h.run('AJANDA_OZET()').kalemler.length < ozet.kalemler.length);
    const kutu = k.querySelectorAll('label').find((l) => l.textContent.includes('Vergi son günleri')).querySelector('input'); kutu.click(); h.ilerlet(5); assert.equal(h.db.ajandaAyar.vergi, false); assert.equal(k.querySelectorAll('.aj-vergi').length, 0); assert.equal(k.querySelectorAll('.aj-basvuru').length, 1);
    h.dugme(k, 'Takvim Dosyası (.ics)').click(); await h.tik(); await h.tik(); const d = h.cagri.filter((x) => x[0] === 'studio-save').at(-1)[1].data; assert.equal(d.split('BEGIN:VEVENT').length - 1, 1); assert.deepEqual([...d.matchAll(/TRIGGER:(\S+)/g)].map((m) => m[1]), ['-PT15H', '-P2DT15H']);
    k.querySelectorAll('label').find((l) => l.textContent.includes('Görüşme / başvuru')).querySelector('input').click(); h.ilerlet(5); assert.match(k.textContent, /Bu ufukta tarih yok/); h.dugme(k, 'Takvim Dosyası (.ics)').click(); await h.tik(); assert.match(h.toast(), /aktarılacak tarih yok/); h.dugme(k, 'Ajandayı Kopyala').click(); assert.match(h.toast(), /Kopyalanacak tarih yok/);
  }
});
test('Mükellef varken kaynak panodur: verilen kalem listelenmez, gecikmişler ayrıca uyarılır; nakit açığı günü ajandaya düşer', async () => {
  const h = sayfaAc({ seed: { mukellefler: [{ ...KAYA, bas: '2026-12-01', ts: 1 }], mukellefDurum: {}, nakitPlan: { genel: { acilis: 100, kalemler: [{ id: 'k1', ad: 'Kira', yon: 'cikis', tutar: 500, tarih: '2027-01-05', tekrar: 'yok', bitis: '', ts: 1 }], ts: 1 } } } });
  assert.ok(h.run("MODUL.ac('mevzuat','ajanda')")); const k = h.el('bolum_ajanda'); assert.match(k.textContent, /kaynak: Mükellefler sekmesindeki şirketler/); assert.match(k.textContent, /Bekleyen: Kaya Tekstil A\.Ş\./); assert.match(k.textContent, /gecikmiş yükümlülük takvime yazılmaz/);
  assert.match(k.textContent, /Nakit açığı/); assert.match(k.textContent, /kasa bu tarihte 400,00 TL eksiye düşüyor/); assert.equal(k.querySelectorAll('.aj-nakit').length, 1);
  const ilk = h.run('AJANDA_OZET()').kalemler.find((x) => x.tur === 'vergi'); const kalemId = ilk.id.slice(2, ilk.id.lastIndexOf(':')); h.run(`store.set('mukellefDurum', { 'm1|${kalemId}': { d: 'verildi', ts: 5 } })`); h.run("MODUL.ac('mevzuat','ajanda')"); assert.ok(!h.run('AJANDA_OZET()').kalemler.some((x) => x.id === ilk.id), 'verilen kalem ajandadan düşer');
});
test('Sesle: "ajandayı aç" sekmeyi açar; "takvim dosyasını indir" başka paneldeyken de Ajanda’yı açıp dosyayı yazar; tarih yoksa nedenini söyler', async () => {
  const soyle = async (h, m) => { h.yay('sesli-komut', m); return bekle(h, 3000); };
  const h = sayfaAc({ invoke: { 'studio-save': () => 'CopilotPRO Ajanda.ics' } }); assert.match(await soyle(h, 'ajandayı aç'), /Ajanda açıldı/); assert.ok(h.acik('mevzuatPanel')); assert.equal(h.el('mevzuatPanel').dataset.alt, 'ajanda'); h.el('studyoBtn').click(); assert.ok(h.acik('studyoPanel'));
  assert.match(await soyle(h, 'takvim dosyasını indir'), /kaydedildi: CopilotPRO Ajanda\.ics/); assert.ok(h.acik('mevzuatPanel')); assert.equal(h.el('mevzuatPanel').dataset.alt, 'ajanda'); assert.equal(h.cagri.filter((x) => x[0] === 'studio-save' && x[1].tur === 'ics').length, 1);
  h.run("store.set('ajandaAyar', { vergi: false, basvuru: false, nakit: false })"); assert.match(await soyle(h, 'ajanda dosyasını indir'), /aktarılacak tarih yok/); assert.equal(h.cagri.filter((x) => x[0] === 'studio-save').length, 1, 'boş takvim yazılmaz');
  assert.deepEqual(S.coz('takvim dosyasını indir').adimlar[0], { id: 'indir', p: { d: 'ics' }, kapsam: 'APP' }); assert.equal(S.coz('vergi takvimini göster').adimlar[0].p.modul, 'takvim', 'takvim sekmesi komutu karışmaz'); assert.equal(S.coz('yaklaşan tarihleri göster').adimlar[0].p.modul, 'ajanda');
  const tel = sayfaAc({ mobil: true }); tel.run("window.sesliKomutYaz('ajandayı aç')"); await bekle(tel); assert.equal(tel.el('mevzuatPanel').dataset.alt, 'ajanda'); assert.match(src('pwa/mobil.js').slice(src('pwa/mobil.js').indexOf('const MODUL_SOZ')), /\['ajanda', \//);
});

/* ================= 4) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; son gün hesaplanmaz; sayfada bir kez ve Mükellefler’den sonra; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/ajanda.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, 'ajanda yereldir');
  assert.doesNotMatch(k, /nextBusinessDay|getUTCDay\(\) === [06]|BEYAN\.gun|HADLER|ORAN\b/, 'ajanda son gün ya da oran hesaplamaz: tek kaynak vergi_takvimi.js'); assert.match(k, /K\.kalemler\(m, durum, an, uz, \{ geri: 0, ileri: a\.gun \}\)/); assert.match(k, /T\.tumu\(an, \{ mukellef: 'kurum', berat: 'ay', \.\.\.nesne\('takvimAyar'\) \}, uz\)/);
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/ajanda.js"').length, 2); assert.ok(sira('vergi_takvimi') < sira('kapanis_liste') && sira('kapanis_liste') < sira('mukellef') && sira('mukellef') < sira('ajanda') && sira('nakit') < sira('ajanda') && sira('ajanda') < sira('sesli_niyet'), 'Mevzuat: Takvim → Kapanış → Mükellefler → Ajanda');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/ajanda\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); assert.ok(derle.scriptList(s).includes('renderer/ajanda.js'));
  const komut = src('renderer/sesli_komut.js'); assert.match(komut, /ics: \/\\\(\\\.ics\\\)\$\//); assert.match(komut, /tur === 'ics' \? takvimDosyasi\(\)/);
});
