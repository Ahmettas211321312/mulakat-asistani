'use strict';
// Göz Teması: akıllı sığdırma (yazı boyu + şerit yüksekliği) ve kaygan otomatik akış (renderer/goz_akis.js, gozmodu.js, index.js).
// Gerçek pencere yoktur: ölçüm, saat ve kareler (requestAnimationFrame) elle verilir. Gerçek pencere testi e2e/app.spec.js içindedir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderer, main } = require('./canli_ortam');
const { sayfaAc } = require('./sahte_sayfa');
const A = require('../renderer/goz_akis');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');

/* ================= 1) Sığdırma ================= */
// 600 px genişlikte sarılan düz metin: yazı büyüdükçe satıra daha az harf sığar
const metin = (harf, en = 600) => (font, satir) => Math.ceil(harf / Math.floor(en / (font * 0.52))) * satir;
const MASA = { tercih: 17.5, cerceve: 28, taban: 120, tavan: 240, oran: 1.28 };
const sig = (harf, ek = {}) => A.sigdir({ ...MASA, ...ek, olc: metin(harf) });

test('Sığdırma: kısa cevap 120 px şeritte kalır, yazı okunur sınırların (13–18 px) içinde en büyük boydadır', () => {
  const r = sig(120);
  assert.deepEqual([r.yukseklik, r.akis], [120, false]);
  assert.ok(r.font >= 17.5 && r.font <= 18, String(r.font));
  assert.ok(metin(120)(r.font, r.satir) <= r.gorunen, 'cevabın tamamı görünür');
});

test('Sığdırma: orta cevapta yazı küçülmez, şerit cevap kadar yükselir (en çok 240 px); cevabın tamamı tek bakışta görünür', () => {
  const r = sig(420);
  assert.equal(r.font, 17.5);
  assert.ok(r.yukseklik > 120 && r.yukseklik <= 240 && !r.akis, JSON.stringify(r));
  assert.equal(r.yukseklik, metin(420)(r.font, r.satir) + 28, 'yükseklik tam içerik kadardır: yarım satır kalmaz');
  assert.equal(r.gorunen % r.satir, 0);
});

test('Sığdırma: tavana ulaşınca yazı 13 px’e kadar küçülür; yine sığmayan uzun cevapta akış açılır ve görünen alan tam satırdır', () => {
  const orta = sig(900);
  assert.deepEqual([orta.yukseklik, orta.akis], [240, false]);
  assert.ok(orta.font < 17.5 && orta.font >= A.EN_KUCUK, String(orta.font));
  assert.ok(metin(900)(orta.font, orta.satir) <= orta.gorunen);

  const uzun = sig(2600);
  assert.equal(uzun.akis, true);
  assert.equal(uzun.font, A.AKIS_FONT);
  assert.ok(uzun.yukseklik <= 240 && uzun.yukseklik > 200, String(uzun.yukseklik));
  assert.ok(uzun.yukseklik - 28 >= uzun.gorunen && uzun.yukseklik - 28 - uzun.gorunen <= 2, 'şerit görünen alandan en çok 2 px fazladır (ekran ölçeği payı)');
  assert.equal(uzun.gorunen % uzun.satir, 0, 'hiçbir satır ortadan kesilmez');
  assert.ok(metin(2600)(uzun.font, uzun.satir) > uzun.gorunen);
});

test('Sığdırma: her uzunlukta yazı 13–18 px, satır yüksekliği tam piksel, yükseklik taban–tavan arasında; akış yoksa içerik sığar', () => {
  for (const olcu of [MASA, { tercih: 19, cerceve: 34, taban: 204, tavan: 260, oran: 1.45 }, { ...MASA, tercih: 11 }, { ...MASA, tercih: 30 }, { ...MASA, tavan: 100 }]) {
    for (let harf = 1; harf <= 6000; harf += 37) {
      const r = A.sigdir({ ...olcu, olc: metin(harf) });
      const tavan = Math.max(olcu.taban, olcu.tavan);
      assert.ok(r.font >= 13 && r.font <= 18, `${harf}: ${r.font}`);
      assert.ok(Number.isInteger(r.satir) && Number.isInteger(r.yukseklik));
      assert.ok(r.yukseklik > olcu.taban - (r.akis ? r.satir : 1) && r.yukseklik <= tavan, `${harf}: ${r.yukseklik}`); // akışta tam satıra yuvarlanır
      if (r.akis) assert.equal(r.gorunen % r.satir, 0); else assert.ok(metin(harf)(r.font, r.satir) <= r.gorunen, `${harf} taşıyor`);
    }
  }
  // Cevap uzadıkça şerit geri küçülmez (akışa geçerken yalnız tam satıra yuvarlanır: bir satırdan az)
  let once = 0; for (let harf = 10; harf <= 3000; harf += 10) { const r = sig(harf); const y = r.yukseklik; assert.ok(y > once - r.satir, `${harf}: ${once} → ${y}`); once = Math.max(once, y); }
});

test('Okuma hızı: metin sesli okuma temposunda baştan sona akar; çarpanla hızlanır, sınırların dışına çıkmaz', () => {
  const h = A.okumaHizi({ icerik: 700, harf: 1400 });
  assert.equal(h, 7, '1400 harf ≈ 100 sn → 700 px / 100 sn');
  assert.equal(A.okumaHizi({ icerik: 700, harf: 1400, carpan: 1.5 }), 10.5);
  assert.ok(A.okumaHizi({ icerik: 10, harf: 99999 }) >= 2 && A.okumaHizi({ icerik: 99999, harf: 1 }) <= 70);
  assert.ok(Number.isFinite(A.okumaHizi({ icerik: 300, harf: 0 })));
  assert.deepEqual([1, 1.25, 1.5, 0.75].map(A.sonrakiHiz), [1.25, 1.5, 0.75, 1]);
  assert.deepEqual(A.HIZLAR.map(A.hizEtiketi), ['.75×', '1×', '1.25×', '1.5×']);
  assert.deepEqual(['1.25', 'x', null, '9'].map(A.gecerliHiz), [1.25, 1, 1, 1]);
});

/* ================= 2) Kaygan akış ================= */
// Sahte ekran: 60 kare/sn. kareler(n) n kare ilerletir; her karede kaydırma konumu kaydedilir
function ekran({ icerik = 600, yuk = 200 } = {}) {
  const e = { t: 0, ust: 0, yuk, icerik, sira: new Map(), no: 0, iz: [], durumlar: [], yuvarla: (v) => v };
  e.k = A.kaydirici({
    simdi: () => e.t,
    kare: (f) => { e.sira.set(++e.no, f); return e.no; },
    kareIptal: (k) => e.sira.delete(k),
    oku: () => ({ ust: e.ust, yuk: e.yuk, icerik: e.icerik }),
    yaz: (konum) => { e.kesirli = konum; e.ust = e.yuvarla(Math.floor(konum)); return e.ust; },
    degisti: (d) => e.durumlar.push(d)
  });
  e.kareler = (n = 1, ms = 1000 / 60) => { for (let i = 0; i < n; i++) { e.t += ms; const [[k, f]] = e.sira; e.sira.delete(k); f(); e.iz.push(e.kesirli); } };
  e.sure = (ms) => e.kareler(Math.round(ms / (1000 / 60)));
  return e;
}

test('Akış: cevap taştıktan kısa süre sonra başlar; her karede okuma hızı kadar, geri gitmeden ve sıçramadan ilerler (60 kare/sn)', () => {
  const e = ekran(); e.k.basla({ hiz: 30, gecikme: 1000 });
  e.sure(950); assert.equal(e.ust, 0, 'bekleme süresinde yerinde durur'); assert.equal(e.k.durum().oynuyor, false);
  e.sure(100); const ilk = e.kesirli; assert.ok(ilk > 0 && ilk < 3, String(ilk));
  e.iz.length = 0; e.sure(2000);
  const adim = e.iz.slice(1).map((v, i) => v - e.iz[i]);
  assert.ok(adim.every((d) => d > 0.49 && d < 0.51), 'her kare 30 px/sn ÷ 60 = 0,5 px: kesirli konum pürüzsüz akar');
  assert.ok(Math.abs(e.kesirli - ilk - 60) < 0.6, `2 sn'de 60 px: ${e.kesirli - ilk}`);
  assert.equal(e.sira.size, 1, 'tek bir kare zinciri çalışır');
});

test('Akış: fare üstüne gelince anında durur, ayrılınca kısa süre sonra sürer; tekerlek ve dokunma süreli duraklatır', () => {
  const e = ekran(); e.k.basla({ hiz: 60, gecikme: 0 }); e.sure(500);
  e.k.tut('fare'); const yer = e.kesirli; e.sure(3000); assert.equal(e.kesirli, yer, 'fare üstündeyken hiç kaymaz'); assert.equal(e.k.durum().oynuyor, false);
  e.k.birak('fare'); e.sure(300); assert.equal(e.kesirli, yer, 'ayrılır ayrılmaz değil');
  e.sure(400); assert.ok(e.kesirli > yer, 'kısa süre sonra kaldığı yerden');

  const teker = e.kesirli; e.k.ara('teker'); e.ust = 5; // kullanıcı tekerlekle yukarı sardı
  e.sure(2000); assert.equal(e.ust, 5, 'tekerlekten sonra beklerken kullanıcının yerine dokunulmaz');
  e.sure(800); assert.ok(e.kesirli > 5 && e.kesirli < teker, 'akış kullanıcının bıraktığı yerden sürer; eski yere sıçramaz');

  // Cümle takibi şeridi yumuşakça (kare başına 1 px) ilerletirse akış oradan sürer; eski yere geri sıçramaz
  e.k.ara('konusma'); const k0 = e.ust; for (let i = 0; i < 90; i++) { e.ust += 1; e.kareler(1); } assert.equal(e.ust, k0 + 90);
  e.sure(2800); assert.ok(e.kesirli > k0 + 90 && e.kesirli < k0 + 130, `${k0} → ${e.kesirli}`);

  e.k.ara('dokun'); const d = e.kesirli; e.sure(1000); e.k.ara('dokun'); e.sure(2000); assert.equal(e.kesirli, d, 'parmak hareket ettikçe süre yenilenir');
  e.sure(800); assert.ok(e.kesirli > d);
});

test('Akış: fare akış başlamadan önce şeridin üstündeyse de durur; düğme / Boşluk duraklatması kullanıcı sürdürene kadar kalır', () => {
  const e = ekran(); e.k.tut('fare'); e.k.basla({ hiz: 60, gecikme: 0 });
  e.sure(1500); assert.equal(e.ust, 0);
  e.k.birak('fare'); e.sure(1000); assert.ok(e.ust > 0);

  assert.equal(e.k.elle(), true); const yer = e.kesirli; e.sure(5000); assert.equal(e.kesirli, yer);
  e.k.tut('fare'); e.k.birak('fare'); e.sure(2000); assert.equal(e.kesirli, yer, 'fare gelip gitse de elle duraklatma kalkmaz');
  e.k.ara('dokun'); assert.equal(e.k.elle(), false); e.sure(100); assert.ok(e.kesirli > yer, '"sürdür" süreli beklemeyi (dokunma) beklemez');
  const son = e.durumlar.at(-1); assert.deepEqual([son.oynuyor, son.elleDurdu, son.ust, son.alt], [true, false, true, true], 'üstte ve altta devam var: kenar geçişleri açık');
});

test('Akış: sona gelince durur ve taşmaz; cevap uzarsa sürer; "sürdür" baştan başlatır; yeni cevap ve kapanış kareleri bırakır', () => {
  const e = ekran({ icerik: 260, yuk: 200 }); e.k.basla({ hiz: 60, gecikme: 0 });
  e.sure(3000); assert.equal(e.ust, 60); assert.deepEqual([e.k.durum().bitti, e.k.durum().oynuyor], [true, false]);
  assert.equal(e.durumlar.at(-1).alt, false, 'sonda alt geçiş kapanır');
  e.icerik = 320; e.sure(600); assert.ok(e.ust > 60 && e.ust <= 120, 'akış sürerken gelen yeni satırlar da okunur');
  e.sure(3000); assert.equal(e.ust, 120);
  e.k.elle(true); e.k.elle(false); e.sure(50); assert.ok(e.ust < 10, 'sondayken sürdür: baştan');

  e.k.basla({ hiz: 60, gecikme: 500 }); assert.equal(e.ust, 0, 'yeni cevap baştan başlar'); assert.equal(e.sira.size, 1);
  e.k.elle(true); e.k.basla({ hiz: 60, gecikme: 0 }); e.sure(200); assert.ok(e.ust > 0, 'önceki cevabın duraklatması yeni cevaba taşınmaz');
  e.k.dur(); assert.equal(e.sira.size, 0); assert.equal(e.k.durum().acik, false);
  assert.equal(e.k.elle(), false, 'akış yokken düğme iş yapmaz');
});

test('Akış: ekran ölçeği kaydırma konumunu kesirli / yuvarlanmış geri verse de (Windows %125, %150) akış durmaz ve geri sıçramaz', () => {
  for (const yuvarla of [(v) => Math.round(v * 1.25) / 1.25, (v) => Math.round(v * 1.5) / 1.5, (v) => Math.floor(v * 1.75) / 1.75, (v) => Math.max(0, v - 1), (v) => v + 0.9]) {
    const e = ekran({ icerik: 3000 }); e.yuvarla = yuvarla; e.k.basla({ hiz: 4, gecikme: 0 }); e.iz.length = 0; e.sure(5000);
    const adim = e.iz.slice(1).map((v, i) => v - e.iz[i]);
    assert.ok(adim.every((d) => d > 0.06 && d < 0.07), `her karede 4 px/sn ÷ 60 ilerler: ${Math.min(...adim)}–${Math.max(...adim)}`);
    assert.ok(Math.abs(e.kesirli - 20) < 0.2, String(e.kesirli));
  }
});

test('Tanılama: akışın neden ilerlemediği adıyla okunur (bekleme, fare, süreli tutma, elle, söz takibi, son); akış yokken de hata vermez', () => {
  const e = ekran({ icerik: 2000 }); const n = () => e.k.ayrinti().neden;
  assert.match(n(), /^akış yok/); assert.deepEqual(e.k.ayrinti().tutma, []);
  e.k.basla({ hiz: 30, gecikme: 1000 }); assert.equal(n(), 'başlama bekleniyor'); assert.equal(e.k.ayrinti().baslamaya, 1000);
  e.sure(1200); assert.equal(n(), 'akıyor'); assert.deepEqual([e.k.ayrinti().acik, e.k.ayrinti().hiz, e.k.ayrinti().baslamaya], [true, 30, 0]);
  e.k.tut('fare'); e.k.ara('teker'); assert.equal(n(), 'tutuluyor: fare, teker'); assert.deepEqual(e.k.ayrinti().tutma, ['fare', 'teker (2500 ms)']);
  e.k.birak('fare', 0); e.sure(3000); assert.equal(n(), 'akıyor');
  e.k.elle(true); assert.equal(n(), 'elle duraklatıldı'); e.k.elle(false);
  e.k.sozHedef(500); assert.equal(n(), 'söz takibi'); e.k.sozBirak();
  e.k.sozHedef(99999); e.sure(8000); assert.equal(n(), 'sona geldi'); assert.equal(e.k.ayrinti().konum, 1800);
  e.k.dur(); assert.match(n(), /^akış yok/);
  assert.match(src('renderer/gozmodu.js'), /window\.gozAkisDurum = \(\) => \(kaydir \? kaydir\.ayrinti\(\) : null\);/);
});

test('Akış: uyuyan sekme uyanınca metin sıçramaz; şerit açılırken okunan yerden sürer (başa sarmaz)', () => {
  const e = ekran({ icerik: 2000 }); e.k.basla({ hiz: 60, gecikme: 0 }); e.sure(500);
  const yer = e.kesirli; e.kareler(1, 30000); assert.ok(e.kesirli - yer <= 6.01, `30 sn'lik tek kare en çok 0,1 sn sayılır: ${e.kesirli - yer}`);
  const y = ekran({ icerik: 2000 }); y.ust = 300; y.k.basla({ hiz: 60, gecikme: 0, bastan: false }); y.sure(1000);
  assert.ok(y.ust >= 355 && y.ust <= 365, String(y.ust));
});

test('Fare: şerit duran imlecin altında açılırsa ya da büyürse akış kilitlenmez; imleç art arda oynayınca "üstüne geldi" sayılır', () => {
  const f = A.fareIzleyici();
  assert.equal(f.gor(900, 1000, 0), false, 'ilk olay (pencere imlecin altına geldi) yalnız çıpadır');
  for (let i = 0; i < 50; i++) assert.equal(f.gor(900, 1000, i * 16), false, 'duran imleçten gelen yinelenen olaylar sayılmaz');
  assert.deepEqual([f.gor(901, 1000, 900), f.gor(899, 1001, 916), f.gor(902, 998, 932)], [false, false, false], 'titreme (3 px altı) sayılmaz');
  assert.equal(f.gor(900, 1040, 1000), false, 'tek bir konum sıçraması (pencere yükseldi, başka bir kaynak konum bildirdi) sayılmaz');
  for (let i = 0; i < 50; i++) assert.equal(f.gor(900, 1040, 1016 + i * 16), false);
  assert.equal(f.gor(600, 700, 5000), false, 'seyrek sıçramalar da sayılmaz (aralarında 400 ms’den fazla var)'); assert.equal(f.gor(900, 1040, 9000), false);
  assert.equal(f.gor(905, 1040, 9016), true, 'art arda ikinci yer değiştirme: kullanıcı imleci oynatıyor'); assert.equal(f.gor(912, 1041, 9032), true);
  f.unut(); assert.equal(f.gor(500, 500, 9100), false, 'şeritten çıkıp yeniden girince çıpa yenilenir'); assert.equal(f.gor(520, 500, 9116), false); assert.equal(f.gor(540, 500, 9132), true);
  assert.deepEqual([f.gor(NaN, 1, 0), f.gor(undefined, undefined, 0)], [false, false]);

  // Uçtan uca: imleç şeridin üstünde dururken gelen cevap kendiliğinden akar; şerit yükselince gelen tek olay da tutmaz; imleç oynayınca durur
  const e = ekran(); const iz = A.fareIzleyici(); const olay = (x, y) => { if (iz.gor(x, y, e.t)) e.k.tut('fare'); };
  olay(900, 1000); e.k.basla({ hiz: 60, gecikme: 0 }); olay(900, 1000); e.sure(500); olay(900, 969); e.sure(500); olay(700, 800); e.sure(500);
  assert.ok(e.ust > 80, `duran imleç ve tek tek sıçramalar akışı tutmaz: ${e.ust}`);
  olay(705, 800); e.kareler(1); olay(712, 801); const yer = e.kesirli; e.kareler(1); olay(720, 803); e.sure(2000); assert.equal(e.kesirli, yer, 'oynayan imleç anında durdurur');
  iz.unut(); e.k.birak('fare'); e.sure(1000); assert.ok(e.kesirli > yer);
  assert.match(src('renderer/gozmodu.js'), /fare\.gor\(e\.screenX, e\.screenY, performance\.now\(\)\)/); assert.doesNotMatch(src('renderer/gozmodu.js'), /'(?:pointerenter|mouseenter)', \(\) => kaydir\.tut/);
});

/* ================= 2b) Söz takibi ve konuşma iskeleti ================= */
const CEVAP = ['Öncelikle dönem sonunda mizanı çıkarır, sonra envanter kayıtlarını kontrol ederim.', 'Kasa ve banka mutabakatlarını yaparım.', 'Geçen yıl 12.000 lira tutarında bir farkı bu şekilde yakaladım.',
  'Amortisman ve reeskont kayıtlarını atarım.', 'Son olarak geçici vergi beyannamesini hazırlar, yüzde 20 oranını kontrol ederim.', 'Bu süreç genelde 3 gün sürer.'];

test('Söz takibi: ara sonuçlarla kelime kelime ilerler, eklere takılmaz; tek kelimeyle ve ilgisiz sözle ilerlemez, asla geri gitmez', () => {
  const s = A.sozIzleyici(); s.guncelle(CEVAP);
  assert.deepEqual(s.dinle('dönem', false), { ilerledi: false, kayip: false, cumle: 0, oran: 0 }, 'tek kelime rastlantı olabilir');
  const a = s.dinle('dönem sonunda', false); assert.deepEqual([a.ilerledi, a.cumle], [true, 0]);
  const b = s.dinle('dönem sonunda mizanı çıkarırım sonra envanter kayıtlarına bakarım', false); // "çıkarır → çıkarırım", "kayıtlarını → kayıtlarına"
  assert.ok(b.ilerledi && b.cumle === 0 && b.oran > a.oran && b.oran >= 0.8, JSON.stringify(b));
  const ayni = s.dinle('dönem sonunda mizanı çıkarırım sonra envanter kayıtlarına bakarım', true); assert.equal(ayni.oran, b.oran, 'aynı söz yeniden gelince yerinde kalır');
  const c = s.dinle('kasa ve banka mutabakatı yaparım', true); assert.deepEqual([c.ilerledi, c.cumle, c.oran], [true, 1, 1]);
  assert.equal(s.dinle('şey bugün hava çok güzel', true).ilerledi, false);
  assert.equal(s.dinle('dönem sonunda mizanı çıkarırım', true).ilerledi, false, 'okunmuş cümle yeniden söylenince geri sarmaz'); assert.equal(s.durum().cumle, 1);
  const d = s.dinle('amortisman ve reeskont kayıtlarını', true); assert.deepEqual([d.ilerledi, d.cumle], [true, 3], 'aday bir cümleyi atladı: şerit yetişir');
  const e = s.dinle('yüzde 20 oranını kontrol ederim', true); assert.deepEqual([e.ilerledi, e.cumle], [true, 4]);
  const f = s.dinle('bu süreç genelde 3 gün sürer', true); assert.deepEqual([f.ilerledi, f.cumle, f.bitti], [true, 5, true]);
});

test('Söz takibi: cevap akarken uzasa da imleç korunur; söz cevaptan koparsa "kayıp" bildirir; uzağa atlamak için en az 3 kelime gerekir', () => {
  const s = A.sozIzleyici(); s.guncelle(CEVAP.slice(0, 2));
  assert.equal(s.dinle('dönem sonunda mizanı çıkarır', true).cumle, 0);
  s.guncelle(CEVAP); assert.equal(s.durum().imlec >= 3, true, 'yeni cümleler eklenince baştan başlamaz');
  s.guncelle(['Bambaşka bir cevap geldi.', 'İkinci cümle.']); assert.equal(s.durum().imlec, -1, 'cevap değiştiyse imleç sıfırlanır');

  const k = A.sozIzleyici(); k.guncelle(CEVAP); k.dinle('dönem sonunda mizanı çıkarır', true);
  let r; for (let i = 0; i < 5; i++) r = k.dinle('aslında ben o dönemde başka bir şirkette çalışıyordum', true); // 8 kelime × 5
  assert.deepEqual([r.ilerledi, r.kayip], [false, true]);
  // Ara sonuçlar birikimlidir: aynı cümlenin uzayan hâli kelimeleri yeniden saymaz
  const b = A.sozIzleyici(); b.guncelle(CEVAP); b.dinle('dönem sonunda', true);
  for (let i = 0; i < 40; i++) r = b.dinle('bugün hava güzel', false); assert.equal(r.kayip, false, '3 kelimelik ara sonuç 40 kez gelse de 3 kelimedir');

  const u = A.sozIzleyici(); u.guncelle(CEVAP); u.dinle('dönem sonunda mizanı', true);
  assert.equal(u.dinle('oranını kontrol', true).cumle, 0, 'iki kelime: yakındaki "kontrol ederim" olabilir, 30 kelime ileriye atlanmaz');
  assert.equal(u.dinle('tutarında bir farkı bu şekilde yakaladım', true).cumle, 2, 'uzun ve sıralı eşleşme atlar');
  const uzak = A.sozIzleyici(); uzak.guncelle([...CEVAP, ...Array.from({ length: 8 }, (_, i) => `Ara adım ${i} için ilgili defter kayıtlarını ayrıca gözden geçiririm.`), 'Yönetime kısa bir kapanış raporu sunarım.']); uzak.dinle('dönem sonunda mizanı', true);
  assert.equal(uzak.dinle('kapanış raporu', true).ilerledi, false, 'çok uzaktaki iki kelime yetmez'); assert.equal(uzak.dinle('yönetime kısa bir kapanış raporu sunarım', true).cumle, 14, 'aday paragraf atladı: 4+ kelimelik eşleşme uzakta da bulunur');
  assert.doesNotThrow(() => { const bos = A.sozIzleyici(); bos.dinle('merhaba dünya', true); bos.guncelle([]); bos.dinle('', false); bos.guncelle('tek blok cevap metni burada'); bos.dinle('tek blok cevap', true); });
});

test('Söz takibi akışı: şerit adayın okuduğu yere yumuşakça gelir, aday durunca bekler; duraklatmalar geçerlidir; kopunca süreli akışa döner', () => {
  const e = ekran({ icerik: 2000 }); e.k.basla({ hiz: 30, gecikme: 60000 }); // süreli akış daha başlamadı
  e.k.sozHedef(120); e.iz.length = 0; e.sure(300);
  assert.ok(e.kesirli > 30 && e.kesirli < 120, `hemen hareket eder ama sıçramaz: ${e.kesirli}`); assert.equal(e.k.durum().mod, 'soz');
  const adim = e.iz.slice(1).map((v, i) => v - e.iz[i]); assert.ok(adim.every((d) => d > 0 && d < 7.1), `kare başına en çok 420 px/sn ÷ 60: ${Math.max(...adim)}`);
  e.sure(3000); assert.ok(Math.abs(e.kesirli - 120) < 0.5, String(e.kesirli));
  const yer = e.kesirli; e.sure(10000); assert.ok(Math.abs(e.kesirli - yer) < 0.5, 'aday susunca şerit bekler (süreli akış devreye girmez)'); assert.equal(e.k.durum().bitti, false);
  e.k.sozHedef(60); e.sure(500); assert.ok(e.kesirli >= yer, 'geri gitmez');
  e.k.sozHedef(400); e.k.tut('fare'); const t = e.kesirli; e.sure(1000); assert.equal(e.kesirli, t, 'fare üstündeyken söz takibi de durur');
  e.k.birak('fare'); e.sure(4500); assert.ok(Math.abs(e.kesirli - 400) < 0.5);
  e.k.elle(true); e.k.sozHedef(600); e.sure(1000); assert.ok(e.kesirli < 401, 'elle duraklatma söz takibinden güçlüdür'); e.k.elle(false); e.sure(3000); assert.ok(Math.abs(e.kesirli - 600) < 0.5);
  e.k.sozBirak(); assert.equal(e.k.durum().mod, 'sure'); e.sure(1000); assert.ok(e.kesirli > 620 && e.kesirli < 640, `kopunca okuma hızında sürer: ${e.kesirli}`);
  assert.deepEqual([e.durumlar.at(-1).mod, e.durumlar.some((d) => d.mod === 'soz')], ['sure', true]);
  e.k.sozHedef(99999); e.sure(8000); assert.equal(e.ust, 1800, 'sonu aşmaz'); assert.equal(e.k.durum().bitti, true);
  e.k.basla({ hiz: 30, gecikme: 0 }); assert.equal(e.k.durum().mod, 'sure', 'yeni cevap süreli akışla başlar');
  const y = ekran(); y.k.sozHedef(100); assert.equal(y.k.durum().mod, 'sure', 'akış yokken (cevap sığıyorken) söz takibi iş yapmaz');
});

test('Konuşma iskeleti: en çok 4 kısa ifade; ilk cümle, rakamlı cümleler ve son cümle cevaptaki sırayla; dolgu sözler atılır, rakam korunur', () => {
  assert.deepEqual(A.iskelet(CEVAP), ['Dönem sonunda mizanı çıkarır', 'Geçen yıl 12.000 lira tutarında bir farkı…', 'Geçici vergi beyannamesini hazırlar · %20', 'Bu süreç genelde 3 gün sürer']);
  assert.deepEqual(A.iskelet(['I first reconcile the bank accounts, then review 15 open invoices.', 'We closed the books in 3 days.']), ['I first reconcile the bank accounts · 15', 'We closed the books in 3 days']);
  assert.deepEqual([A.iskelet([]), A.iskelet(['Evet.']), A.iskelet(null), A.iskelet('Tek cümlelik kısa bir cevap veriyorum.')], [[], [], [], ['Tek cümlelik kısa bir cevap veriyorum']]);
  const uzun = A.iskelet(Array.from({ length: 12 }, (_, i) => `Bu ${i + 1}. adımda ilgili kayıtları dikkatle inceler ve gerekli düzeltmeleri yaparım.`));
  assert.equal(uzun.length, 4); for (const x of uzun) assert.ok(x.replace(/ · .*/, '').split(' ').length <= 7, x);
  assert.deepEqual(A.iskelet(CEVAP, { enCok: 2 }).length, 2);
});

test('Söz ve iskelet bağlantısı: aday kanalının ara ve kesin sonuçları şeride iletilir; iskelet yalnız görünümdür, kartın metni değişmez', async () => {
  const h = sayfaAc({ seed: { audioSource: 'both' } }); const gelen = []; h.ctx.gozSoz = (m, k) => gelen.push([m, k]);
  h.run("handleCandidateResult({ is_final: false }, 'dönem sonunda'); handleCandidateResult({ is_final: true }, 'dönem sonunda mizanı çıkarırım')");
  assert.deepEqual(gelen, [['dönem sonunda', false], ['dönem sonunda mizanı çıkarırım', true]]);
  const app = src('renderer/app.js'); assert.equal((app.match(/window\.gozSoz\?\.\(/g) || []).length, 1); assert.ok(app.indexOf('candidateIsLeak(clean)') < app.indexOf('window.gozSoz?.('), 'yankı (hoparlörden dönen ses) söz sayılmaz');
  const g = src('renderer/gozmodu.js'); assert.match(g, /setAttribute\('data-ozet', metin\)/); assert.doesNotMatch(g, /\.textContent = (?!sozde)[^;]*iskelet/); assert.match(g, /if \(!card \|\| card !== akisKart\) return;/);
  const html = src('index.html');
  assert.match(html, /html\.goz\.goz-ozet \.qa-a\[data-ozet\]::before \{ content: attr\(data-ozet\); display: block; white-space: pre-line;/);
  assert.match(html, /html\.goz\.goz-ozet \.qa-a\[data-ozet\] > \* \{ display: none; \}/); assert.match(html, /^\s*#gozOzetBtn \{ display: none; \}/m);
  assert.match(html, /<button id="gozOzetBtn" type="button"[^>]*aria-pressed="false">/);
  // Düğme: varsayılan kapalı; açılınca kök sınıf ve aria durumu değişir, şerit kapalıyken de hata vermez
  const kokEl = h.belge; assert.ok(!kokEl.classList.contains('goz-ozet')); assert.equal(h.el('gozOzetBtn').getAttribute('aria-pressed'), 'false');
  h.el('gozOzetBtn').onclick(); assert.ok(kokEl.classList.contains('goz-ozet')); assert.equal(h.el('gozOzetBtn').getAttribute('aria-pressed'), 'true'); assert.match(h.el('gozOzetBtn').title, /tam metin için cevaba tıkla/);
  h.el('gozBtn').click(); h.ilerlet(200); h.run("gozSoz('dönem sonunda mizanı', false); gozSoz('', true)"); h.el('gozOzetBtn').onclick(); assert.ok(!kokEl.classList.contains('goz-ozet'));
});

/* ================= 3) Ana süreç: şerit yüksekliği ================= */
function pencere(h, bounds = { x: 1407, y: 33, width: 471, height: 655 }, alan = { x: 0, y: 0, width: 1920, height: 1040 }) {
  const w = { b: { ...bounds }, min: [320, 240], giden: [], olay: {}, boyutlanir: true, boyutIzi: [] };
  const d = { workArea: alan, bounds: alan };
  Object.assign(h.electron.screen, { getAllDisplays: () => [d], getPrimaryDisplay: () => d, getCursorScreenPoint: () => ({ x: 900, y: 500 }), getDisplayNearestPoint: () => d, getDisplayMatching: () => d });
  const wc = { isDestroyed: () => false, send: (...a) => w.giden.push(a) };
  Object.assign(w, { webContents: wc, isDestroyed: () => false, isMinimized: () => false, isVisible: () => true, showInactive: () => {}, getBounds: () => ({ ...w.b }),
    setMinimumSize: (x, y) => { w.min = [x, y]; }, setResizable: (v) => { w.boyutlanir = v; }, setContentProtection: () => {}, setAlwaysOnTop: () => {}, on: (k, f) => { w.olay[k] = f; },
    setBounds: (b) => { w.b = { ...b, width: Math.max(b.width, w.min[0]), height: Math.max(b.height, w.min[1]) }; w.boyutIzi.push(w.b.height); } });
  h.run('(w) => { win = w; }')(w);
  return w;
}
const ALT_ORTA = { x: 640, y: 912, width: 640, height: 120 };

test('Şerit yüksekliği: yalnız ana pencereden ve yalnız Göz Teması açıkken; 120–240 px arasında, alt kenar yerinde kalarak yukarı büyür', () => {
  const h = main(); const w = pencere(h); const once = w.getBounds(); const iste = (px, sender = w.webContents) => h.ipc['goz-yukseklik']({ sender }, px);
  iste(200); assert.deepEqual(w.b, once, 'şerit kapalıyken pencere boyutu değişmez');
  h.run('gozModuDegistir()'); assert.deepEqual(w.b, ALT_ORTA);
  iste(206, { baska: true }); assert.deepEqual(w.b, ALT_ORTA, 'başka pencereden gelen istek yok sayılır');
  iste(206); assert.deepEqual(w.b, { x: 640, y: 1032 - 206, width: 640, height: 206 }); assert.equal(w.boyutlanir, false, 'kenardan boyutlandırma yine kapalı');
  iste(999); assert.deepEqual(w.b, { x: 640, y: 1032 - 240, width: 640, height: 240 }, 'tavan 240 px: ekranı kapatmaz');
  for (const kotu of [0, -5, NaN, 'abc', null, undefined, {}]) { iste(kotu); assert.deepEqual(w.b, ALT_ORTA, String(kotu)); iste(180); }
  iste(120.4); assert.deepEqual(w.b, ALT_ORTA, 'kısa cevapta eski boyuta ve yere birebir döner');
  iste(240); h.run('gozModuDegistir()'); assert.deepEqual(w.b, once, 'kapanınca pencere eski konum ve boyutuna döner'); assert.deepEqual([w.boyutlanir, w.min], [true, [320, 240]]);
  h.run('gozModuDegistir()'); assert.deepEqual(w.b, ALT_ORTA, 'her açılış 120 px ile başlar');
  assert.match(src('index.js'), /GOZ_SIZE = \{ width: 640, height: 120 \}/); assert.match(src('index.js'), /GOZ_MAX_YUKSEKLIK = 240;/);
});

test('Şerit yüksekliği: kullanıcının sürüklediği yer korunur; ekran dışına taşmaz; ekran düzeni değişince yükseklik kaybolmaz', () => {
  const h = main(); const w = pencere(h); const iste = (px) => h.ipc['goz-yukseklik']({ sender: w.webContents }, px);
  h.run('gozModuDegistir()');
  h.run('gozTasindi = true'); w.b = { ...w.b, x: 100, y: 300 }; // kullanıcı şeridi taşıdı (will-move)
  iste(220); assert.deepEqual(w.b, { x: 100, y: 200, width: 640, height: 220 }, 'yatay yer aynı, alt kenar aynı');
  iste(120); assert.deepEqual(w.b, { x: 100, y: 300, width: 640, height: 120 });
  w.b = { ...w.b, y: 20 }; iste(240); assert.deepEqual(w.b, { x: 100, y: 0, width: 640, height: 240 }, 'üstten taşmaz');
  h.run('ensureOnScreen()'); assert.equal(w.b.height, 240, 'ekran olayı yüksekliği 120’ye düşürmez'); assert.equal(w.b.x, 100);

  // Kesirli ekran ölçeği: pencere her yerleştirmede 1 px sola ve yukarı yuvarlansa da şerit cevaptan cevaba kaymaz
  const d = main(); const dw = pencere(d); d.run('gozModuDegistir()'); const ham = dw.setBounds; dw.setBounds = (b) => ham({ ...b, x: b.x - 1, y: b.y - 1 });
  for (let i = 0; i < 12; i++) d.ipc['goz-yukseklik']({ sender: dw.webContents }, i % 2 ? 120 : 230);
  assert.ok(Math.abs(dw.b.x - 640) <= 1 && Math.abs(dw.b.y - 912) <= 1 && dw.b.height === 120, `12 cevaptan sonra: ${JSON.stringify(dw.b)}`);
  dw.b = { ...dw.b, x: 300, y: 500 }; d.ipc['goz-yukseklik']({ sender: dw.webContents }, 200); assert.ok(Math.abs(dw.b.x - 300) <= 1 && Math.abs(dw.b.y + dw.b.height - 620) <= 1, 'kullanıcı taşıdıysa yeni yeri esas alınır');

  const k = main(); const kw = pencere(k, undefined, { x: 0, y: 0, width: 800, height: 200 }); k.run('gozModuDegistir()');
  k.ipc['goz-yukseklik']({ sender: kw.webContents }, 240); assert.ok(kw.b.height <= 200 && kw.b.y >= 0, JSON.stringify(kw.b));
});

/* ================= 4) Arayüz bağlantısı ve kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / satır içi betik yok; yeni kanal beyaz listede; betik sırası ve paket kuralları doğru', () => {
  for (const f of ['renderer/goz_akis.js', 'renderer/gozmodu.js']) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function\(|document\.write/.test(src(f)), f);
  const html = src('index.html');
  assert.ok(!/<script(?![^>]*src=)|\son\w+="/.test(html), 'satır içi betik ve olay işleyici yok');
  const s = (ad) => html.indexOf(`<script src="renderer/${ad}.js">`); assert.ok(s('app') < s('goz_akis') && s('goz_akis') < s('gozmodu') && s('goz_akis') > 0);
  assert.match(src('preload.js'), /const SEND = new Set\(\[[^\]]*'goz-yukseklik'/);
  assert.match(src('index.js'), /safeOn\('goz-yukseklik', \(e, yukseklik\) => \{ if \(winAlive\(\) && e\.sender === win\.webContents\) gozYukseklikAyarla\(yukseklik\); \}\);/);
  assert.ok(JSON.parse(src('package.json')).build.files.includes('renderer/**/*.js'));
  assert.match(JSON.parse(src('package.json')).scripts.posttest, /node test\/goz_akis\.test\.js/);
  assert.match(src('renderer/gozmodu.js'), /requestAnimationFrame/); assert.doesNotMatch(src('renderer/goz_akis.js'), /\b(?:document|window|bridge|fetch)\b\s*[.(]/, 'saf mantık: DOM ve ağ yok');
});

test('Görünüm: kaydırma çubuğu gizli, üst / alt kenarda yumuşak geçiş; duraklat / hız düğmesi yalnız akış varken, mevcut 2 düğme yerinde', () => {
  const html = src('index.html');
  assert.match(html, /html\.goz #answerBox \{[^}]*overflow-y: auto;[^}]*scrollbar-width: none;/);
  assert.match(html, /html\.goz #answerBox::-webkit-scrollbar \{ display: none;/);
  assert.match(html, /html\.goz\.goz-akis #answerBox \{[^}]*-webkit-mask-image: linear-gradient\(to bottom, transparent 0,[^}]*mask-image: linear-gradient\(to bottom, transparent 0,/);
  assert.match(html, /\.goz-yukari #answerBox \{ --goz-ust: 16px; \}/); assert.match(html, /\.goz-asagi #answerBox \{ --goz-alt: 18px; \}/);
  assert.match(html, /html\.goz \.qa-a, html\.goz \.qa-a\.tp, html\.goz \.kopru \{ font-size: var\(--goz-font, calc\(var\(--ans-font\) \+ 4\.5px\)\); line-height: var\(--goz-satir, 1\.28\); \}/);
  assert.match(html, /html\.goz\.goz-akis #answerBox \{ max-height: var\(--goz-gorunen, none\); \}/);
  assert.match(html, /^\s*#gozAkisBtn \{ display: none; \}/m);
  assert.match(html, /\.goz\.goz-akis \.popup > #gozAkisBtn[^{]*\{ display: flex !important; \}/);
  assert.match(html, /\.goz #gozAkisBtn \{[^}]*-webkit-app-region: no-drag;/);
  const kenar = html.slice(html.indexOf('id="gozKenar"'), html.indexOf('</div>', html.indexOf('id="gozKenar"')));
  assert.deepEqual([...kenar.matchAll(/<button id="(\w+)"/g)].map((m) => m[1]), ['gozDinleBtn', 'gozNormalBtn'], 'mikrofon ve normal görünüm düğmeleri değişmedi');
  assert.match(html, /<button id="gozAkisBtn" type="button"[^>]*aria-pressed="false"><svg class="ak-dur"[\s\S]*?<svg class="ak-oyna"[\s\S]*?<span id="gozHizEtiket">1×<\/span><\/button>/);
  const css = src('pwa/mobil.css');
  assert.match(css.split('\n').find((x) => x.startsWith('.pwa.goz .popup {')), /height: calc\(var\(--goz-yuk, 204px\) \+ env\(safe-area-inset-bottom\)\); max-height: 100dvh;/);
  assert.match(css, /\.pwa\.goz \.qa-a, \.pwa\.goz \.qa-a\.tp, \.pwa\.goz \.kopru \{ font-size: var\(--goz-font, calc\(var\(--ans-font\) \+ 3px\)\); line-height: var\(--goz-satir, 1\.45\); \}/);
  assert.match(css, /\.pwa\.goz #gozAkisBtn \{ width: 44px; height: 44px;/, 'telefonda dokunma hedefi 44 px');
});

test('Arayüz: Göz Teması masaüstünde ve PWA’da hatasız açılıp kapanır; düğme ve kısayol akış yokken iş yapmaz, mikrofon düğmesi çalışır', () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); const kokEl = h.belge;
    h.el('gozBtn').click(); h.ilerlet(200); assert.ok(kokEl.classList.contains('goz'), `mobil=${mobil}`);
    assert.equal(h.giden('goz-yukseklik').length, 0, 'ölçüm yapılamayan ortamda pencere boyutu istenmez');
    h.el('gozAkisBtn').onclick(); h.el('gozAkisBtn').oncontextmenu({ preventDefault() {} }); h.ilerlet(200);
    assert.equal(h.el('gozHizEtiket').textContent, '1.25×'); h.el('gozAkisBtn').oncontextmenu({ preventDefault() {} }); h.el('gozAkisBtn').oncontextmenu({ preventDefault() {} }); h.el('gozAkisBtn').oncontextmenu({ preventDefault() {} });
    assert.equal(h.el('gozHizEtiket').textContent, '1×');
    assert.match(h.el('gozAkisBtn').title, /Boşluk/); assert.ok(!kokEl.classList.contains('goz-akis') && !kokEl.classList.contains('goz-durdu'));
    let n = 0; h.el('listenBtn').click = () => { n++; }; h.el('gozDinleBtn').onclick(); assert.equal(n, 1);
    h.el('gozNormalBtn').click(); h.ilerlet(200); assert.ok(!kokEl.classList.contains('goz'));
    assert.deepEqual(['--goz-font', '--goz-satir', '--goz-yuk', '--goz-gorunen'].map((v) => kokEl.style[v] || ''), ['', '', '', ''], 'şerit kapanınca ölçüler temizlenir');
  }
  // Betik yüklenemese de (GOZ_AKIS yok) şerit eskisi gibi çalışır: canlı akış etkilenmez
  const r = renderer({ jdProfiles: { NAZALI: 'x' } }); r.run('window.GOZ_AKIS = undefined');
  new (require('node:vm').Script)(src('renderer/gozmodu.js')).runInContext(r.context);
  r.element('gozBtn').onclick(); assert.ok(r.run('document.documentElement').classList.contains('goz'));
  assert.equal(r.run('gozKart(null)'), true); r.run('gozAkis(null)');
  r.element('gozNormalBtn').onclick(); assert.ok(!r.run('document.documentElement').classList.contains('goz'));
});
