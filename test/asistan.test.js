'use strict';
// Asistan (renderer/asistan.js): kayıt indeksi, doğal dille çapraz sorgu, günlük brifing, proaktif hatırlatma, sesli komut ve ekran
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const A = require('../renderer/asistan.js'); const S = require('../renderer/sesli_komut.js'); const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..');
const an = Date.parse('2026-12-29T09:00:00+03:00'); const GUN = 86400000;
const fis = (id, tarih, satici, toplam, kalemler, durum = 'onaylandi', ek = {}) => ({ id, companyId: ek.sirket, no: 1, durum, personel: ek.personel || 'Ali Kaya', belge: { tarih, satici, toplam, toplamKdv: 1, kalemler } });
const DEPO = {
  masraf: {
    'Kaya Tekstil A.Ş.': { fisler: [fis('a', '2026-11-05', 'Lokanta A', 1200, [{ kat: 'yemek', t: 1200 }]), fis('b', '2026-11-20', 'Shell', 3000, [{ kat: 'binek_yakit', t: 2500 }, { kat: 'yemek', t: 500 }]), fis('c', '2026-12-10', 'Otel Z', 9000, [{ kat: 'konaklama', t: 9000 }], 'taslak', { personel: 'Zeynep Arslan' })], dosyalar: [{ id: 'd', no: 1, baslik: 'Ankara', bas: '2026-11-01', bit: '2026-11-03', avans: 5000, durum: 'onaylandi' }] },
    'Demir Ltd': { fisler: [fis('e', '2026-12-28', 'Taksi', 450.5, [{ kat: 'ulasim', t: 450.5 }], 'uyarili')], dosyalar: [] }
  },
  basvurular: [{ id: 'p', sirket: 'Setur', pozisyon: 'Muhasebe Uzmanı', asama: 'teklif', tarih: '2026-12-29', teklif: '95 bin net' }, { id: 'q', sirket: 'PwC', asama: 'teknik', tarih: '2026-12-30' }, { id: 'r', sirket: 'Eski A.Ş.', asama: 'ret', tarih: '2026-12-29' }],
  teklifler: [{ id: 't', ad: 'Setur', maas: 120000, tur: 'brut' }], provaHistory: [{ id: 'x', score: 80, pass: true, ts: an - GUN, konu: 'KDV' }, { id: 'y', score: 50, ts: an - 40 * GUN, konu: 'TFRS' }],
  companyHistories: { Setur: [{ q: 'Kur farkı nasıl kaydedilir?', ts: an - 3600000 }], Genel: [{ q: 'genel soru', ts: an }] }, gmKey: 'AIza-gizli', cvText: 'özgeçmiş'
};
const BEYAN = [{ sirket: 'Kaya Tekstil A.Ş.', k: { son: '2026-12-28', ad: 'KDV-1', donem: 'Kasım 2026', gecikti: true, durum: 'bekliyor', kalan: -1 } }, { sirket: 'Kaya Tekstil A.Ş.', k: { son: '2027-01-26', ad: 'MUHSGK', donem: 'Aralık 2026', durum: 'bekliyor', kalan: 28 } }, { sirket: 'Demir Ltd', k: { son: '2026-12-31', ad: 'KDV-2', donem: 'Kasım 2026', durum: 'verildi', bitti: true, kalan: 2 } }, { sirket: 'Demir Ltd', k: { son: '2027-03-01', ad: 'Geçici vergi', donem: '2026 4. dönem', durum: 'bekliyor', kalan: 62 } }];
const IX = A.indeks(DEPO, { beyan: BEYAN }); const sor = (q) => A.sor(q, IX, an);

test('İndeks: bütün şirketlerin kayıtları tek listeye iner; anahtar, özgeçmiş ve belge görüntüsü girmez; bozuk kayıt çökmez', () => {
  assert.deepEqual(Object.fromEntries(Object.keys(A.TUR).map((t) => [t, IX.filter((x) => x.tur === t).length])), { masraf: 4, seyahat: 1, basvuru: 3, teklif: 1, beyan: 4, prova: 2, gorusme: 2 });
  assert.deepEqual(A.sirketler(IX), ['Kaya Tekstil A.Ş.', 'Demir Ltd', 'Setur', 'PwC', 'Eski A.Ş.'], '"Genel" şirket sayılmaz'); assert.ok(!JSON.stringify(IX).includes('AIza') && !JSON.stringify(IX).includes('özgeçmiş'));
  assert.deepEqual(A.indeks(null), []); assert.deepEqual(A.indeks({ masraf: { X: { fisler: [null, 5, { belge: null }], dosyalar: 'bozuk' } }, basvurular: 'x', provaHistory: [{ score: 'a' }], companyHistories: { Y: [{ ts: 1 }] } }, { beyan: [{ k: { son: 'kötü' } }] }).map((x) => x.tur), ['masraf']);
});

test('Sorgu: şirket + ay + kategori + işlem birlikte çözülür; kategori sorulunca fişin yalnız o kalemleri toplanır; nasıl anlaşıldığı yazılır', () => {
  let r = sor('Kaya Tekstil kasım yemek giderleri toplamı'); assert.equal(r.yorum, 'Masraf fişleri · Kaya Tekstil A.Ş. · Kasım 2026 · Yemek · toplam'); assert.equal(r.sayi, 2); assert.equal(r.toplam, 1700, 'Shell fişinin yalnız 500 TL yemek kalemi sayılır'); assert.equal(r.ozet, '2 fiş, toplam 1.700,00 TL.');
  assert.deepEqual(r.tablo.satirlar.map((x) => [x[2], x[5]]), [['Shell', 500], ['Lokanta A', 1200]]); assert.deepEqual(r.tablo.toplam, [5]);
  r = sor('kaya tekstilin kasım ayı masrafları'); assert.equal(r.toplam, 4200, 'kategori yoksa fişin toplamı'); assert.equal(sor('yakıt harcamaları').toplam, 2500); assert.equal(sor('demir masraf kaç tane').ozet, '1 fiş.'); assert.equal(sor('2026 masraf toplamı').toplam, 13650.5);
  r = sor('bu ay en yüksek 5 masraf'); assert.equal(r.suzgec.islem, 'enb'); assert.deepEqual(r.tablo.satirlar.map((x) => x[2]), ['Otel Z', 'Taksi']); assert.match(r.ozet, /^En yüksek 2 fiş: Otel Z 9\.000,00 TL, Taksi 450,50 TL/); assert.deepEqual(sor('en düşük 1 masraf').tablo.satirlar.map((x) => x[2]), ['Taksi']);
  assert.equal(sor('4. çeyrek masraf ortalaması').ortalama, 3412.63); assert.equal(sor('onay bekleyen fişler').sayi, 2); assert.deepEqual(sor('onay bekleyen fişler').suzgec.durum, ['taslak', 'uyarili']); assert.equal(sor('masraflarda "otel" geçenler').sayi, 1);
  // Zaman: bugün 29.12.2026
  for (const [q, ad, n] of [['bugünkü masraflar', 'bugün', 0], ['dünkü masraflar', 'dün', 1], ['bu hafta masraflar', 'bu hafta', 1], ['geçen ay masraflar', 'geçen ay', 2], ['son 30 gün masraflar', 'son 30 gün', 2], ['aralık masrafları', 'Aralık 2026', 2], ['ocak masrafları', 'Ocak 2026', 0], ['geçen yıl masraflar', 'geçen yıl', 0], ['2026 q4 masraflar', '2026 4. çeyrek', 4]]) { r = sor(q); assert.equal(r.suzgec.zaman.ad, ad, q); assert.equal(r.sayi, n, q); }
});

test('Gruplama: şirket, kategori ve ay bazında adet ve tutar; kategori kırılımında kalemler ayrı ayrı sayılır', () => {
  assert.deepEqual(sor('masraflar şirket bazında').tablo.satirlar, [['Kaya Tekstil A.Ş.', 3, 13200], ['Demir Ltd', 1, 450.5]]); assert.deepEqual(sor('geçen ay masraflar kategori bazında').tablo.satirlar, [['Binek araç yakıtı', 1, 2500], ['Yemek', 2, 1700]]);
  assert.deepEqual(sor('masraflar aylık').tablo.satirlar, [['Kasım 2026', 2, 4200], ['Aralık 2026', 2, 9450.5]]); assert.deepEqual(sor('masraflar personel bazında').tablo.satirlar.map((x) => x[0]), ['Zeynep Arslan', 'Ali Kaya']); assert.deepEqual(sor('masraflar durum bazında').tablo.satirlar.map((x) => x[0]).sort(), ['Onaylandı', 'Taslak', 'Uyarılı']);
});

test('Diğer türler: beyanlar (varsayılan: gecikmiş + 30 gün), başvurular, teklifler, seyahat, prova ve görüşme soruları', () => {
  let r = sor('beyanlar'); assert.equal(r.yorum, 'Beyan ve yükümlülükler · gecikmişler ve önümüzdeki 30 gün · Bekliyor / Hazır / Gecikmiş'); assert.deepEqual(r.tablo.satirlar.map((x) => [x[1], x[2], x[3]]), [['Kaya Tekstil A.Ş.', 'KDV-1 · Kasım 2026', 'Gecikmiş'], ['Kaya Tekstil A.Ş.', 'MUHSGK · Aralık 2026', 'Bekliyor']]);
  assert.equal(sor('gecikmiş beyanlar').sayi, 1); assert.equal(sor('bu hafta hangi beyanlar var').sayi, 2); assert.equal(sor('mart beyanları').suzgec.zaman.ad, 'Mart 2027', 'yükümlülükte yazılmayan yıl ileriye bakar'); assert.equal(sor('demir verilen beyanlar').sayi, 1); assert.match(sor('gecikmiş beyanlar').ozet, /^1 yükümlülük: Kaya Tekstil A\.Ş\. KDV-1 · Kasım 2026 \(28\.12\.2026\)/);
  r = sor('teklif aşamasındaki başvurular'); assert.equal(r.suzgec.tur, 'basvuru'); assert.deepEqual(r.tablo.satirlar.map((x) => x[1]), ['Setur']); assert.equal(sor('başvurular').sayi, 3); assert.equal(sor('reddedilen başvurular').sayi, 1);
  r = sor('tekliflerim'); assert.equal(r.suzgec.tur, 'teklif'); assert.equal(r.ozet, '1 teklif: Setur 120.000,00 TL (brüt).'); assert.equal(sor('açık avanslar').tablo.satirlar[0][2], 'Ankara');
  assert.equal(sor('son 30 gün prova puanları').ozet, '1 prova, ortalama puan 80.'); assert.equal(sor('prova puanları').sayi, 2); r = sor('Setur görüşmesinde ne soruldu'); assert.deepEqual(r.tablo.satirlar.map((x) => x[2]), ['Kur farkı nasıl kaydedilir?']);
});

test('Anlaşılmayan soru için tahmin yürütülmez: örnekler döner; uzun ve zararlı girdi güvenle sınırlanır', () => {
  for (const q of ['hava nasıl', 'merhaba', '', '  ', 'x', 'kaya', '12345']) { const r = sor(q); assert.equal(r.anlasildi, false, q); assert.ok(r.ornekler.length >= 5); assert.match(r.mesaj, /anlayamadım/); }
  const t0 = process.hrtime.bigint(); const r = sor(`masraf ${'a '.repeat(50000)}`); assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 200); assert.equal(r.anlasildi, true, 'soru 300 karakterde kesilir'); assert.equal(sor('masraf <script>alert(1)</script> __proto__').anlasildi, true);
  for (const o of A.ORNEK) assert.equal(sor(o).anlasildi, true, o); assert.equal(A.sor('masraf', null, an).sayi, 0); assert.equal(sor('masraflar').kesik, false);
  const cok = A.indeks({ masraf: { X: { fisler: Array.from({ length: 450 }, (_, i) => fis(`f${i}`, '2026-12-01', 'S', 10, [{ kat: 'yemek', t: 10 }])) } } }); const b = A.sor('masraflar', cok, an); assert.equal(b.sayi, 450); assert.equal(b.toplam, 4500); assert.equal(b.tablo.satirlar.length, 200); assert.equal(b.kesik, true);
});

test('Sorgu: satıcı, kişi, konu ve yükümlülük adı süzgeç olur; istenen ad kayıtlarda yoksa sonuç boştur (bütün kayıtlar onun yerine sayılmaz); dikkate alınmayan söz bildirilir', () => {
  let r = sor('shell fişleri'); assert.equal(r.yorum, 'Masraf fişleri · adında "shell" geçen'); assert.deepEqual([r.sayi, r.toplam, r.atlanan], [1, 3000, '']); assert.equal(sor('Shell\'den alınan fişler').sayi, 1, 'ek almış ad da bulunur');
  r = sor('opet fişleri'); assert.equal(r.yorum, 'Masraf fişleri · adında "opet" geçen'); assert.equal(r.ozet, 'Bu süzgece uyan kayıt yok.', 'bilinmeyen satıcı için bütün fişler toplanmaz'); assert.equal(sor('kaya tekstil aralık shell fişleri').sayi, 0, 'ad öteki süzgeçlerle birlikte uygulanır');
  r = sor('zeynep arslanın masrafları'); assert.equal(r.yorum, 'Masraf fişleri · adında "zeynep arslanın" geçen'); assert.deepEqual(r.tablo.satirlar.map((x) => x[2]), ['Otel Z']); // personel adı
  r = sor('shell'); assert.equal(r.yorum, 'Masraf fişleri · adında "shell" geçen', 'tür sözü yokken ad tek türde geçiyorsa o tür'); assert.equal(sor('setur').anlasildi, false, 'şirket adı tek başına tür belirtmez'); assert.equal(sor('yarın hava nasıl').anlasildi, false);
  r = sor('kasım masrafları acaba toplamı'); assert.equal(r.toplam, 4200); assert.equal(r.atlanan, 'Kayıt adlarında geçmediği için dikkate alınmayan söz: "acaba".'); assert.equal(sor('lokanta fişleri').suzgec.adlar.length, 0, 'kategori sözü ad sayılmaz'); assert.equal(sor('toplam masraf').suzgec.adlar.length, 0);
  assert.equal(sor('setur görüşmesinde kur farkı soruldu mu').sayi, 1); r = sor('setur görüşmesinde reeskont soruldu mu'); assert.deepEqual([r.sayi, r.yorum, r.ozet], [0, 'Görüşme soruları · Setur · içinde "reeskont" geçen', 'Bu süzgece uyan kayıt yok.'], 'görüşme sorularında her serbest söz aranan konudur: sorulmadıysa sonuç boştur'); assert.equal(sor('tfrs prova puanları').sayi, 1);
  // Yükümlülük adı: KDV-2 özelken genel KDV süzgeci eklenmez; muhtasar = MUHSGK
  r = sor('kdv ne zaman'); assert.equal(r.yorum, 'Beyan ve yükümlülükler · gecikmişler ve önümüzdeki 30 gün · KDV · Bekliyor / Hazır / Gecikmiş'); assert.deepEqual(r.tablo.satirlar.map((x) => x[2]), ['KDV-1 · Kasım 2026']);
  assert.deepEqual(sor('muhtasar ne zaman').tablo.satirlar.map((x) => x[2]), ['MUHSGK · Aralık 2026']); assert.deepEqual(sor('2027 geçici vergi').tablo.satirlar.map((x) => x[2]), ['Geçici vergi · 2026 4. dönem']); assert.deepEqual(sor('verilen kdv 2 beyanları').suzgec.yuk, [{ igne: 'kdv-2', ad: 'KDV-2' }]); assert.equal(sor('verilen kdv 2 beyanları').sayi, 1);
  // Tekil "en ..." sorusu tek kayıt ister; başvuru özetinde aşama ve tarih yazar
  r = sor('en pahalı fiş hangisi'); assert.equal(r.yorum, 'Masraf fişleri · en yüksek'); assert.equal(r.ozet, 'En yüksek fiş: Otel Z 9.000,00 TL (10.12.2026).'); assert.equal(r.tablo.satirlar.length, 1); assert.equal(sor('en yüksek masraflar').tablo.satirlar.length, 4);
  assert.equal(sor('setur başvurusu ne durumda').ozet, '1 başvuru: Setur (Teklif, 29.12.2026).'); assert.equal(sor('kaç başvuru var').ozet, '3 başvuru.');
});

test('Günlük brifing: gecikmiş ve acil işler başta; kapanış, masraf, avans, başvuru, nakit ve telefon kutusu tek listede; hiçbiri yoksa boş', () => {
  const pano = { mukellefler: [{ m: { ad: 'Kaya' }, kalemler: [{ ad: 'KDV-1', donem: 'Kasım 2026', son: '2026-12-28', gecikti: true, kalan: -1 }, { ad: 'MUHSGK', donem: 'Kasım 2026', son: '2026-12-30', acil: true, kalan: 1 }, { ad: 'KDV-2', donem: 'Aralık 2026', son: '2027-01-04', kalan: 6 }, { ad: 'Berat', donem: 'x', son: '2027-01-14', kalan: 16 }, { ad: 'Eski', donem: 'y', son: '2026-12-25', bitti: true, kalan: -4 }] }] };
  const b = A.brifing({ an, pano, masraf: DEPO.masraf, basvurular: DEPO.basvurular, kapanis: { kalan: 2, eksik: [{ ad: 'Aralık 2026', eksik: [1, 2] }] }, nakit: [{ ad: 'Genel', r: { ozet: { dip: { tutar: -110000, tarih: '2027-01-05', hafta: 2 }, ilk: { tarih: '2026-12-31', tutar: -50000, hafta: 1 } } } }, { ad: 'Kaya', r: { ozet: { dip: { tutar: 500, tarih: '2027-01-05', hafta: 2 }, ilk: null } } }], gelen: 2 });
  assert.equal(b.bugun, '2026-12-29'); assert.deepEqual(b.maddeler.map((m) => [m.oncelik, m.baslik]), [[1, '1 gecikmiş yükümlülük'], [1, '1 yükümlülüğün son günü 3 gün içinde'], [1, 'Bugün 1 görüşme / aşama tarihi'], [1, 'Nakit açığı: 31.12.2026'], [2, 'Bu hafta 1 yükümlülük daha var'], [2, 'Ay bitimine 2 gün: kapanış listesi eksik'], [2, '1 seyahat avansı kapanmamış'], [2, 'Onay bekleyen masraf fişleri'], [2, 'Yarın 1 görüşme / aşama tarihi'], [2, 'Telefondan gelen 2 belge işlenmeyi bekliyor'], [3, 'Onaylanmış, muhasebeleşmeyi bekleyen fişler'], [3, '1 başvuru teklif aşamasında']]);
  assert.equal(b.acil, 4); assert.match(b.maddeler[0].ayrinti, /Kaya: KDV-1 Kasım 2026 \(28\.12\.2026\)/); assert.match(b.maddeler[3].ayrinti, /1\. haftada eksiye düşüyor; en derin açık 110\.000,00 TL \(05\.01\.2027\)/); assert.match(b.maddeler[7].ayrinti, /Kaya Tekstil A\.Ş\.: 1 · Demir Ltd: 1/); assert.deepEqual(b.maddeler[0].git, ['mevzuat', 'mukellef']); assert.deepEqual(b.maddeler[3].git, ['studyo', 'nakit']);
  assert.ok(!b.maddeler.some((m) => /Eski A\.Ş\./.test(m.ayrinti)), 'reddedilen başvurunun tarihi hatırlatılmaz'); assert.equal(A.brifingMetni(b), '4 acil iş var: 1 gecikmiş yükümlülük; 1 yükümlülüğün son günü 3 gün içinde; Bugün 1 görüşme / aşama tarihi (+9).');
  // Mükellef tanımlı değilse genel vergi takvimi; hiçbir şey yoksa boş ve sakin
  const g = A.brifing({ an, takvim: [{ acil: true, ad: 'KDV-1', donem: 'Kasım 2026', son: '2026-12-30' }, { acil: false, ad: 'X', donem: 'y', son: '2027-01-20' }] }); assert.deepEqual(g.maddeler.map((m) => m.baslik), ['Vergi takvimi: 1 yükümlülüğün süresi doluyor']); assert.deepEqual(g.maddeler[0].git, ['mevzuat', 'takvim']);
  const bos = A.brifing({ an }); assert.deepEqual([bos.maddeler, bos.acil], [[], 0]); assert.equal(A.brifingMetni(bos), 'Bugün dikkat isteyen bir iş görünmüyor.'); assert.equal(A.brifing({ an, kapanis: { kalan: 0, eksik: [{ ad: 'Aralık 2026', eksik: [1] }] } }).maddeler[0].oncelik, 1, 'ayın son günü acildir');
  assert.equal(A.brifing({ an, nakit: [{ ad: 'Genel', r: { ozet: { dip: { tutar: -5, tarih: '2027-03-01', hafta: 10 }, ilk: { tarih: '2027-03-01', tutar: -5, hafta: 10 } } } }] }).maddeler[0].oncelik, 2, '14 günden uzak açık acil değildir');
  const gi = A.brifing({ an, nakit: [{ ad: 'Kaya', r: { ozet: { dip: { tutar: 50000, tarih: '2026-12-30', hafta: 1 }, ilk: null, gunIci: { tarih: '2026-12-30', tutar: -130000, gunSonu: 50000, hafta: 1 } } } }] }).maddeler; assert.deepEqual(gi.map((x) => [x.oncelik, x.baslik, x.git]), [[2, 'Gün içi nakit sıkışması (Kaya): 30.12.2026', ['studyo', 'nakit']]]); assert.match(gi[0].ayrinti, /kasa 130\.000,00 TL eksiye düşer; gün sonu 50\.000,00 TL/);
});

test('Ekran: soru kutusu ve örnekler sonucu gösterir, Excel iner; brifing maddesi bölümüne götürür; kayıt ve soru hiçbir yere gönderilmez (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, seed: { masraf: DEPO.masraf, basvurular: DEPO.basvurular, mukellefler: [{ id: 'm1', ad: 'Kaya Tekstil A.Ş.', tur: 'kurum', berat: 'yok', yuk: ['kdv1', 'muhsgk'], bas: '2026-12-01', ts: 1 }] } });
    assert.ok(h.run("MODUL.ac('studyo','asistan')")); const k = h.el('bolum_asistan'); const giris = k.querySelectorAll('input').find((x) => x.type === 'text'); assert.ok(k.textContent.includes('Günlük brifing · 27.12.2026'));
    h.dugme(k, 'Asistana Sor').click(); assert.match(h.toast(), /Önce sorunu yaz/); giris.value = 'kaya tekstil kasım yemek giderleri toplamı'; h.dugme(k, 'Asistana Sor').click();
    assert.ok(k.textContent.includes('Şöyle anladım: Masraf fişleri · Kaya Tekstil A.Ş. · Kasım 2026 · Yemek · toplam') && k.textContent.includes('2 fiş, toplam 1.700,00 TL.'), k.textContent.slice(0, 600));
    h.dugme(k, 'Sonucu Excel’e Aktar (.xlsx)').click(); await h.tik(); const x = h.cagri.find((c) => c[0] === 'xlsx-write'); assert.equal(x[1].sayfalar[0].ad, 'Sonuç'); assert.equal(x[1].sayfalar[0].satirlar.length, 2);
    const giris2 = k.querySelectorAll('input').find((y) => y.type === 'text'); giris2.value = 'hava nasıl'; giris2.ates('keydown', { key: 'Enter' }); assert.ok(k.textContent.includes('Soruyu anlayamadım'), 'Enter da sorar'); const giris3 = k.querySelectorAll('input').find((y) => y.type === 'text'); assert.ok(giris3 !== giris2 && giris3.value === 'hava nasıl' && h.sayfa.document.activeElement === giris3, 'bölüm yeniden kurulunca imleç soru kutusunda kalır');
    k.querySelectorAll('.by-cip button').find((b) => b.textContent === 'gecikmiş beyanlar').click(); assert.ok(k.textContent.includes('Beyan ve yükümlülükler · gecikmişler ve önümüzdeki 30 gün · Gecikmiş'));
    // Brifing: tohumdaki mükellefin Aralık'ta dolan yükümlülükleri, onay bekleyen fişler ve başvuru tarihleri
    const madde = [...h.el('brifingListe').children]; assert.ok(madde.length >= 3); assert.ok(madde.some((m) => m.textContent.includes('Onay bekleyen masraf fişleri'))); const git = madde.find((m) => m.textContent.includes('yükümlülü')); assert.ok(git, 'mükellef yükümlülüğü brifingde');
    h.dugme(git, 'Bölüme Git').click(); assert.ok(h.acik('mevzuatPanel')); assert.equal(h.el('mevzuatPanel').dataset.alt, 'mukellef');
    assert.equal(h.cagri.filter((c) => /llm|web-fetch|gist/i.test(String(c[0]))).length, 0); assert.equal(h.giden('llm-start').length, 0, 'model çağrısı yok'); assert.ok(!JSON.stringify(h.db).includes('yemek giderleri toplamı'), 'soru depoya yazılmaz');
  }
});

test('Proaktif hatırlatma: yalnız acil iş varsa, günde bir kez; dinleme ve canlı cevap sürerken asla; kapatılabilir', () => {
  const h = sayfaAc({ seed: { basvurular: [{ id: 'p', sirket: 'Setur', pozisyon: 'Uzman', asama: 'teknik', tarih: '2026-12-27', ts: 1 }] } });
  h.run('isListening = true'); assert.equal(h.run('BRIFING_HATIRLAT()'), false); assert.equal(h.toast(), ''); h.run('isListening = false'); h.run('isStarting = true'); assert.equal(h.run('BRIFING_HATIRLAT()'), false); h.run('isStarting = false');
  assert.equal(h.run('BRIFING_HATIRLAT()'), true); assert.match(h.toast(), /^Günlük brifing — \d+ acil iş var: .*Bugün 1 görüşme \/ aşama tarihi.*Ayrıntı: Stüdyo → Asistan\.$/); assert.equal(h.db.brifingGun, '2026-12-27');
  h.el('toastBar').textContent = ''; assert.equal(h.run('BRIFING_HATIRLAT()'), false, 'aynı gün ikinci kez hatırlatmaz'); assert.equal(h.toast(), ''); h.ilerlet(GUN); assert.equal(h.run('BRIFING_HATIRLAT()'), true, 'ertesi gün yeni acil iş varsa yeniden hatırlatır'); assert.match(h.toast(), /Vergi takvimi: \d+ yükümlülüğün süresi doluyor/); assert.ok(!/Setur|görüşme/.test(h.toast()), 'dünkü görüşme artık brifingde yok'); assert.equal(h.db.brifingGun, '2026-12-28');
  const k = sayfaAc({ seed: { brifingHatirlat: false, basvurular: [{ id: 'p', sirket: 'Setur', asama: 'teknik', tarih: '2026-12-27', ts: 1 }] } }); assert.equal(k.run('BRIFING_HATIRLAT()'), false, 'kapalıyken hatırlatmaz'); k.run("MODUL.ac('studyo','asistan')"); const kutu = k.el('bolum_asistan').querySelectorAll('input').find((x) => x.type === 'checkbox'); assert.equal(kutu.checked, false); kutu.click(); assert.equal(k.db.brifingHatirlat, true);
  const bos = sayfaAc({ seed: { takvimAyar: { mukellef: 'kurum', berat: 'ay' } } }); bos.ilerlet(10 * GUN); assert.equal(bos.run('BRIFING_HATIRLAT()'), false, 'acil iş yoksa sessiz'); // 06.01.2027: takvimde ≤3 günlük iş yok
  assert.match(src('renderer/asistan.js'), /window\.BRIFING_HATIRLAT = hatirlat; let tik = 0; setInterval\(\(\) => \{ if \(\+\+tik >= 3\) hatirlat\(\); \}, 60000\);/, 'açılışta bildirim yığını yok: ilk denetim üç dakika sonra, sonra dakikada bir');
});

test('Sesli komut: "bugün ne var" brifingi, "asistana sor ..." sorguyu çalıştırır; soru metni zincire bölünmez; telefonda da yerelde çözülür', async () => {
  const id = (s) => { const r = S.coz(s); return r && r.adimlar ? r.adimlar.map((x) => `${x.id}${x.p && x.p.metin ? `:${x.p.metin}` : x.p && x.p.modul ? `:${x.p.modul}` : ''}`).join('+') : null; };
  assert.equal(id('Bugün ne var'), 'brifing'); assert.equal(id('günlük brifingi oku'), 'brifing'); assert.equal(id('bugünkü işlerimi göster'), 'brifing'); assert.equal(id('asistana sor bu ay masraflar ve seyahatler'), 'sorgu:bu ay masraflar ve seyahatler', '"ve" soruyu bölmez');
  assert.equal(id('kayıtlarda ara gecikmiş beyanlar'), 'sorgu:gecikmiş beyanlar'); assert.equal(id('asistanı aç'), 'modul:asistan'); assert.equal(id('mükellef panosunu aç'), 'modul:mukellef'); assert.equal(id('nakit akışını göster'), 'modul:nakit'); assert.equal(id('teklif karşılaştırmayı aç'), 'modul:teklif'); assert.equal(id('telefondan belge almayı aç'), 'modul:telefon');
  assert.equal(id('özet çıkar'), 'ozet', 'görüşme özeti komutu yerinde'); assert.equal(id('birinci takip sorusunu sor'), 'takip.sor'); assert.equal(id('soru üret'), 'soru.uret'); assert.notEqual(id('asistana sor'), 'sorgu', 'boş soru komut sayılmaz');
  const soyle = async (h, m) => { h.yay('sesli-komut', m); for (let t = 0; t < 4000; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
  const h = sayfaAc({ seed: { masraf: DEPO.masraf, basvurular: [{ id: 'p', sirket: 'Setur', asama: 'teknik', tarih: '2026-12-27', ts: 1 }] } });
  assert.match(await soyle(h, 'asistana sor kaya tekstil kasım yemek giderleri toplamı'), /Kaya Tekstil A\.Ş\. · Kasım 2026 · Yemek · toplam: 2 fiş, toplam 1\.700,00 TL\./); assert.ok(h.acik('studyoPanel') && h.el('studyoPanel').dataset.alt === 'asistan');
  assert.match(await soyle(h, 'bugün ne var'), /acil iş var: .*Bugün 1 görüşme/); assert.match(await soyle(h, 'asistana sor hava nasıl'), /anlayamadım/); assert.match(await soyle(h, 'mükellef panosunu aç'), /Mükellefler açıldı/); assert.equal(h.el('mevzuatPanel').dataset.alt, 'mukellef');
  assert.match(await soyle(h, 'nakit akışını göster'), /Nakit Akışı açıldı/); assert.match(await soyle(h, 'teklif karşılaştırmayı aç'), /Teklif açıldı/); assert.equal(h.el('provaPanel').dataset.alt, 'teklif');
  const m = src('pwa/mobil.js'); assert.match(m, /case 'brifing': return root\.MODUL && root\.ASISTAN_BRIFING && root\.MODUL\.ac\('studyo', 'asistan'\) \? root\.ASISTAN_BRIFING\(\)\.metin : '';/); assert.match(m, /const sorgu = \/\^asistana sor \(\.\{3,300\}\)\$\/\.exec\(norm\); if \(sorgu && root\.ASISTAN_SOR\) return \{ steps: \[\{ a: 'sorgu', q: sorgu\[1\] \}\] \};/);
  for (const ad of ['teklif', 'mukellef', 'nakit', 'asistan']) assert.ok(m.slice(m.indexOf('const MODUL_SOZ')).includes(`['${ad}', /`), `telefon: ${ad}`);
  const y = S.yardim('pwa').flatMap((g) => g.komutlar.map((x) => x.id)); assert.ok(y.includes('brifing') && y.includes('sorgu'));
});

test('Kırmızı çizgiler: yeni dosyada innerHTML / eval / ağ ve model çağrısı yok; sayfada bir kez, doğru sırada; canlı hat asistanı çağırmaz; test zincirinde', () => {
  const k = src('renderer/asistan.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|bridge\.invoke\('(?!xlsx-write)/, 'asistan yereldir');
  assert.doesNotMatch(k.slice(0, k.indexOf('Arayüz ===')), /\bdocument\b|\bwindow\b|\bstore\b/, 'saf bölüm DOM ve depo bilmez'); assert.doesNotMatch(k, /gmKey|dgKey|gistPat|cvText|kimlikProfil/, 'anahtar ve kişisel profil okunmaz');
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/asistan.js"').length, 2); assert.ok(sira('mukellef') < sira('asistan') && sira('nakit') < sira('asistan') && sira('kapanis_liste') < sira('asistan') && sira('asistan') < sira('sesli_niyet') && sira('sesli_niyet') < sira('sesli_komut'));
  for (const f of ['renderer/app.js', 'renderer/ozellikler.js']) assert.ok(!/ASISTAN|BRIFING/.test(src(f)), `${f} asistanı çağırmaz`);
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/asistan\.test\.js/);
});
