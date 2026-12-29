'use strict';
// Prova ölçümleri (süre, konuşma hızı, dolgu, STAR) ve zayıf nokta haritası (renderer/prova_olcum.js, prova_akis.js).
// Ağ, model ve gerçek pencere yoktur; arayüz test/sahte_sayfa.js içinde gerçek betiklerle çalışır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sayfaAc } = require('./sahte_sayfa');
const P = require('../renderer/prova_olcum');
const VERI = require('../renderer/veri');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');
const GUN = 86400000; const SIMDI = Date.UTC(2026, 11, 29, 9);

/* ================= 1) Ölçüm ================= */
test('Ölçüm: kelime, süre ve konuşma hızı; klavyeyle yazılan cevapta hız yorumlanmaz, kısa cevapta hiç hesaplanmaz', () => {
  const metin = Array.from({ length: 5 }, (_, c) => `${Array.from({ length: 13 }, (_, i) => `ab${c * 13 + i}`).join(' ')}.`).join(' '); // 5 cümle × 13 kelime
  const dikte = P.olc({ metin, sureMs: 45000, yazmaMs: 30000 });
  assert.deepEqual([dikte.kelime, dikte.sn, dikte.hiz, dikte.sesli], [65, 45, 130, true]); assert.deepEqual(dikte.uyarilar, []);
  const hizli = P.olc({ metin, yazmaMs: 20000 }); assert.equal(hizli.hiz, 195); assert.match(hizli.uyarilar[0], /Hızlı konuşuyorsun \(195 kelime\/dk\)/);
  const yavas = P.olc({ metin, yazmaMs: 45000 }); assert.equal(yavas.hiz, 87); assert.match(yavas.uyarilar[0], /Yavaş/);
  const yazili = P.olc({ metin, yazmaMs: 120000 }); assert.deepEqual([yazili.hiz, yazili.sesli], [33, false]); assert.deepEqual(yazili.uyarilar, [], 'klavye hızı konuşma hızı değildir');
  assert.ok(P.etiketler(yazili).some(([t, tur]) => t === '33 kelime/dk (yazılı)' && tur === ''));
  assert.equal(P.olc({ metin: 'kısa cevap', yazmaMs: 60000 }).hiz, 0); assert.equal(P.olc({ metin, yazmaMs: 900 }).hiz, 0, 'yapıştırılan metinde hız yok');
  assert.deepEqual([P.olc().kelime, P.olc({ metin: '' }).dolgu.oran, P.sure(95), P.sure(8)], [0, 0, '1 dk 35 sn', '8 sn']);
});

test('Ölçüm: dolgu sözcükler sayılır (çok kelimeli ve İngilizce dahil), uzun cümle ve yinelenen kelime uyarılır; temiz cevapta uyarı yok', () => {
  assert.deepEqual(P.dolguSay('Yani, şey... yani aslında İŞTE bir şekilde hallettim; you know, basically.'), { adet: 8, liste: [['yani', 2], ['aslında', 1], ['basically', 1], ['bir şekilde', 1], ['işte', 1], ['şey', 1], ['you know', 1]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')) });
  assert.equal(P.dolguSay('yani yani yani').adet, 3, 'art arda yinelenen dolgu da sayılır');
  assert.equal(P.dolguSay('Şeyma işteki yanıtını aslen verdi, likes it well-known').adet, 0, 'kelimenin parçası dolgu değildir');
  const o = P.olc({ metin: 'Yani KDV beyannamesi şey takip eden ayın yirmi sekizine kadar verilir. Yani 391 ile 191 karşılaştırılır.' });
  assert.equal(o.dolgu.adet, 3); assert.ok(o.dolgu.oran > 15); assert.match(o.uyarilar.join('\n'), /Dolgu sözcük çok: “yani” ×2, “şey” ×1/);
  assert.equal(P.olc({ metin: 'Aslında bu konuda yirmi kelimeden uzun ve düzgün bir cevap veriyorum çünkü mizan, envanter, mutabakat ve beyanname adımlarını sırayla tek tek anlatıyorum burada.' }).uyarilar.length, 0, 'tek dolgu uyarı değildir');
  const uzun = P.olc({ metin: `${Array.from({ length: 40 }, (_, i) => `söz${i}`).join(' ')}. Kısa cümle.` }); assert.equal(uzun.cumle.enUzun, 40); assert.match(uzun.uyarilar.join(), /En uzun cümlen 40 kelime/);
  const tekrar = P.olc({ metin: 'Mutabakatı yaparım. Mutabakat önemlidir. Mutabakatsız kapanış olmaz. Mutabakatları saklarım. Sonra raporu sunarım.' }); assert.equal(tekrar.tekrar.adet, 4); assert.match(tekrar.uyarilar.join(), /4 kez geçti/);
  const temiz = P.olc({ metin: 'KDV-1 beyannamesi takip eden ayın yirmi sekizine kadar verilir. Hesaplanan KDV 391, indirilecek KDV 191 hesapta izlenir. Fark 360 hesaba aktarılır.', yazmaMs: 11000 });
  assert.deepEqual(temiz.uyarilar, []); assert.equal(temiz.star.gerekli, false);
});

test('STAR: yalnız davranışsal soruda aranır; eksik adım adıyla söylenir, sonuç rakamla istenir; Türkçe ve İngilizce', () => {
  const SORU = 'Zor bir müşteriyle yaşadığın bir durumu anlatır mısın?';
  assert.ok(P.davranissalMi(SORU) && P.davranissalMi('Tell me about a time you missed a deadline.') && P.davranissalMi('Hata yaptığın bir an oldu mu?'));
  assert.ok(!P.davranissalMi('KDV-1 beyannamesi ne zaman verilir?') && !P.davranissalMi('What is deferred tax?'));
  const eksik = P.olc({ soru: SORU, metin: 'Geçen yıl önceki şirkette çalışırken bir müşteri mutabakat farkı yüzünden kızmıştı. Hemen cari ekstreyi çıkardım ve müşteriyi aradım.' });
  assert.deepEqual([eksik.star.S, eksik.star.T, eksik.star.A, eksik.star.R, eksik.star.eksik], [true, false, true, false, ['T', 'R']]);
  assert.match(eksik.uyarilar.join(), /STAR’da eksik adım: Görev, Sonuç\. Sonucu bir rakamla bitir/);
  const tam = P.olc({ soru: SORU, metin: 'Geçen yıl önceki şirkette çalışırken bir müşteri mutabakat farkına itiraz etti. Görevim farkı iki gün içinde açıklamaktı. Cari ekstreyi çıkardım, 3 faturayı eşleştirdim. Sonuçta fark 2 gün içinde kapandı.' });
  assert.deepEqual(tam.star.eksik, []); assert.ok(P.etiketler(tam).some(([t, tur]) => t === 'STAR tam' && tur === 'iyi')); assert.deepEqual(tam.uyarilar, []);
  const en = P.olc({ soru: 'Tell me about a time you found an error.', metin: 'At my previous job I was responsible for the month-end close. I reviewed the ledger and fixed a duplicate entry. As a result we closed 2 days earlier.' });
  assert.deepEqual(en.star.eksik, []);
  assert.deepEqual(P.kayit(eksik, 'Davranış'), { kelime: eksik.kelime, dolgu: 0, konu: 'Davranış', star: 'TR' }); assert.equal(P.kayit(tam).star, 'tam');
  const k = P.kayit(P.olc({ metin: 'Dikte edilen yeterince uzun bir cevap metni burada duruyor şimdi tamam.', sureMs: 20000, yazmaMs: 6000 }), 'KDV-1');
  assert.deepEqual(Object.keys(k).sort(), ['dolgu', 'hiz', 'kelime', 'konu', 'sn']); assert.ok(Object.values(k).every((v) => typeof v === 'number' || (typeof v === 'string' && v.length < 81)), 'kayıtta cevap metni yok');
});

/* ================= 2) Zayıf nokta haritası ================= */
const HAVUZ = [{ id: 'kdv1', konu: 'KDV-1' }, { id: 'muhsgk', konu: 'Bordro ve MUHSGK' }, { id: 'kdv2', konu: 'KDV-2 ve Tevkifat' }, { id: 'kur', konu: 'Kur Değerlemesi' }, ...Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, konu: 'İş Geçmişi' }))];
const p = (id, score, gunOnce, ek = {}) => ({ id, score, pass: score >= 70, ts: SIMDI - gunOnce * GUN, ...ek });

test('Harita: konu durumu son 3 provaya göre; eğilim, dolgu ortalaması ve canlı izler; en zayıf konu başta', () => {
  const l = P.harita({ simdi: SIMDI, havuz: HAVUZ, gecmis: [p('kdv1', 40, 9), p('kdv1', 55, 7, { dolgu: 9 }), p('kdv1', 62, 5, { dolgu: 6 }), p('kdv1', 66, 2, { dolgu: 3 }), p('muhsgk', 92, 6), p('muhsgk', 95, 1), p('kdv2', 74, 3), p('kdv2', 81, 1), { id: 'yok', score: 10, ts: SIMDI }, { id: 'kdv1' }, null],
    izler: [{ konu: 'Kur Değerlemesi', tur: 'kisalt', ts: SIMDI - GUN }, { konu: 'Kur Değerlemesi', tur: 'duzelt', ts: SIMDI - 40 * GUN }, { konu: 'x', tur: 'bilinmeyen', ts: SIMDI }] });
  assert.deepEqual(l.map((s) => [s.konu, s.durum]), [['Kur Değerlemesi', 'zayif'], ['KDV-1', 'zayif'], ['İş Geçmişi', 'denenmedi'], ['KDV-2 ve Tevkifat', 'gelisiyor'], ['Bordro ve MUHSGK', 'hazir']]);
  const kdv1 = l[1]; assert.deepEqual([kdv1.adet, kdv1.son, kdv1.egilim, kdv1.dolgu, kdv1.soru], [4, 61, 21, 6, 1], 'son 3: 55, 62, 66 → 61; ilk prova 40 → eğilim +21');
  assert.deepEqual([l[0].canli, l[0].adet, l[0].son], [1, 0, null], '30 günden eski iz sayılmaz; bilinmeyen tür atılır');
  assert.equal(l[2].soru, 30); assert.equal(P.ozet(l), '2 zayıf · 1 gelişiyor · 1 hazır · 1 denenmedi');
  // "KALDI" denen yüksek puan hazır saymaz; iki canlı iz iyi puanlı konuyu da zayıf yapar; kayıttaki konu adı kimlikten önce gelir
  assert.equal(P.harita({ simdi: SIMDI, havuz: HAVUZ, gecmis: [{ id: 'kdv1', score: 90, pass: false, ts: SIMDI }] })[0].durum, 'zayif');
  assert.equal(P.harita({ simdi: SIMDI, havuz: HAVUZ, gecmis: [p('muhsgk', 95, 1)], izler: [1, 2].map((g) => ({ konu: 'Bordro ve MUHSGK', tur: 'kisalt', ts: SIMDI - g * GUN })) })[0].konu, 'Bordro ve MUHSGK');
  assert.equal(P.harita({ simdi: SIMDI, havuz: [], gecmis: [{ id: 'plan:x', konu: 'Elle Konu', score: 50, ts: SIMDI }] })[0].konu, 'Elle Konu');
  assert.deepEqual(P.harita(), []); assert.deepEqual(P.harita({ gecmis: 'bozuk', havuz: [null, {}], izler: 'bozuk' }), []);
});

test('Aralıklı tekrar: iyi bilinen konu daha seyrek sorulur; soru seçiminde zayıf konu, çok sorulu konunun altında ezilmez', () => {
  const vade = (puan, gunOnce) => P.harita({ simdi: SIMDI, havuz: HAVUZ, gecmis: [p('kdv1', puan, gunOnce)] }).find((s) => s.konu === 'KDV-1');
  assert.deepEqual([vade(95, 3).zamani, vade(95, 8).zamani, vade(86, 3).zamani, vade(86, 5).zamani, vade(75, 1).zamani, vade(75, 3).zamani, vade(50, 0).zamani], [false, true, false, true, false, true, true]);
  assert.equal(Math.round((vade(95, 3).vade - SIMDI) / GUN), 4, '95 puan: 7 gün sonra; 3 gün geçti, 4 gün kaldı');
  const l = P.harita({ simdi: SIMDI, havuz: HAVUZ, gecmis: [p('kdv1', 50, 1), p('muhsgk', 95, 1), p('kdv2', 78, 1)] }); const a = Object.fromEntries(l.map((s) => [s.konu, P.agirlik(s)]));
  assert.deepEqual(a, { 'KDV-1': 80, 'Kur Değerlemesi': 8, 'İş Geçmişi': 1, 'KDV-2 ve Tevkifat': 12, 'Bordro ve MUHSGK': 4 });
  assert.ok(a['KDV-1'] > 30 * a['İş Geçmişi'], 'tek sorulu zayıf konu, 30 sorulu denenmemiş konudan daha sık gelir'); assert.ok(Object.values(a).every((x) => x >= 1), 'hiçbir konu tamamen kaybolmaz');
  assert.equal(P.agirlik(null), 2);
});

test('Canlı sorunun konusu adından bulunur (ekli hâliyle de); ilerleme serisi grafik biçimindedir; izler temizlenir ve sınırlanır', () => {
  const K = HAVUZ.map((g) => g.konu);
  assert.equal(P.konuBul('Kur değerlemesini dönem sonunda nasıl yaparsın?', K), 'Kur Değerlemesi'); assert.equal(P.konuBul('KDV-2 tevkifatında indirim ne zaman yapılır?', K), 'KDV-2 ve Tevkifat');
  assert.equal(P.konuBul('Bugün hava nasıl?', K), ''); assert.equal(P.konuBul('', K), ''); assert.equal(P.konuBul('kur', []), '');
  const g = P.ilerleme([p('kdv1', 50, 3, { dolgu: 8 }), p('kdv1', 70, 2), p('kdv1', 85, 1, { dolgu: 2.5 })]);
  assert.deepEqual(g, { tur: 'cizgi', baslik: 'Son 3 prova', etiketler: ['1', '2', '3'], seriler: [{ ad: 'Puan', degerler: [50, 70, 85] }, { ad: 'Dolgu %', degerler: [8, null, 2.5] }] });
  assert.equal(P.ilerleme([p('kdv1', 50, 1)]), null); assert.equal(P.ilerleme(Array.from({ length: 50 }, (_, i) => p('kdv1', i, 1))).etiketler.length, 20);
  assert.ok(require('../renderer/grafik').dogrula(g), 'grafik.js bu veriyi çizer');
  const iz = P.izTemizle([...Array.from({ length: 250 }, (_, i) => ({ konu: 'K', tur: 'kisalt', ts: i, soru: 'gizli soru metni' })), { konu: '', tur: 'kisalt', ts: 1 }, { konu: 'K', tur: 'sil', ts: 1 }, { konu: 'K', tur: 'duzelt' }, null]);
  assert.equal(iz.length, 200); assert.deepEqual(Object.keys(iz[0]), ['konu', 'tur', 'ts'], 'soru ve cevap metni iz kaydına giremez'); assert.equal(iz.at(-1).ts, 249);
});

/* ================= 3) Arayüz ve kayıt ================= */
const sor = (h) => { h.el('provaBtn').click(); h.el('provaTopic').value = 'KDV-1'; h.el('provaNextBtn').click(); };
const yaz = (h, metin) => { const a = h.el('provaAnswer'); a.value = metin; a.ates('input'); };

test('Prova: "Puanla" sonuç kutusuna ölçüm etiketlerini ve önerileri ekler; kayda yalnız sayılar girer, puanlama ve eski alanlar aynen kalır', () => {
  const h = sayfaAc(); sor(h); assert.match(h.el('provaQ').textContent, /^\[KDV-1\]/);
  h.ilerlet(4000); yaz(h, 'Yani'); h.ilerlet(20000);
  const METIN = 'Yani KDV-1 beyannamesi şey takip eden ayın yirmi sekizine kadar verilir. Yani 391 hesaplanan KDV ile 191 indirilecek KDV karşılaştırılır, işte fark 360 hesaba aktarılır ve 190 devreden KDV olarak izlenir. Beyanname geç verilirse usulsüzlük cezası ve gecikme faizi doğar.';
  yaz(h, METIN); h.ilerlet(6000); h.el('provaScoreBtn').click();
  const sonuc = h.el('provaResult'); assert.match(sonuc.textContent, /Puan: \d+\/100/, 'mevcut puanlama satırı duruyor');
  const etiketler = sonuc.querySelectorAll('.olcum-etiket').map((e) => e.textContent);
  assert.deepEqual(etiketler.slice(0, 2), ['30 sn', '120 kelime/dk'], 'süre: soru → puanla; hız: ilk ve son yazış arası 20 sn’de 40 kelime'); assert.ok(etiketler.some((t) => /^dolgu %10/.test(t)));
  assert.ok(sonuc.querySelector('.olcum-etiket.uyari') && sonuc.querySelector('.olcum-etiket.iyi')); assert.match(sonuc.querySelector('.olcum-oneri').textContent, /Dolgu sözcük çok: “yani” ×2/);
  const k = h.db.provaHistory.at(-1);
  assert.deepEqual(Object.keys(k).sort(), ['dolgu', 'hiz', 'id', 'kelime', 'konu', 'pass', 'score', 'sn', 'ts']); assert.deepEqual([k.id, k.konu, k.kelime, k.sn, k.hiz, k.dolgu, typeof k.score], ['kdv1', 'KDV-1', 40, 30, 120, 10, 'number']);
  assert.ok(!JSON.stringify(h.db.provaHistory).includes('beyannamesi'), 'cevap metni kayda girmez');
  // Yeni soruda süre sıfırlanır; cevap silinip yeniden yazılırsa hız baştan ölçülür
  h.el('provaNextBtn').click(); h.ilerlet(2000); yaz(h, 'eski deneme'); h.ilerlet(60000); yaz(h, ''); h.ilerlet(1000); yaz(h, 'KDV'); h.ilerlet(10000); yaz(h, METIN.replace(/Yani |şey |işte /g, '')); h.el('provaScoreBtn').click();
  const k2 = h.db.provaHistory.at(-1); assert.equal(k2.sn, 73); assert.equal(k2.hiz, Math.round(k2.kelime / (10 / 60))); assert.equal(k2.dolgu, 0);
});

test('Şema ve yedek: yeni prova alanları ve izler temizlikten geçer, yabancı alan ve metin atılır; yedekte birleştirilir', () => {
  const t = VERI.clean('provaHistory', [{ id: 'kdv1', score: 80, pass: true, ts: 5, konu: 'KDV-1', kelime: 70, sn: 40, hiz: 130, dolgu: 2.5, star: 'TR', cevap: 'gizli metin', nesne: { a: 1 } }]);
  assert.deepEqual(t, [{ id: 'kdv1', score: 80, pass: true, ts: 5, konu: 'KDV-1', kelime: 70, sn: 40, hiz: 130, dolgu: 2.5, star: 'TR' }]);
  assert.deepEqual(VERI.clean('zayifIzler', [{ konu: 'Kur', tur: 'kisalt', ts: 9, soru: 'gizli', a: 'gizli' }, 'bozuk']), [{ konu: 'Kur', tur: 'kisalt', ts: 9 }]);
  const y = src('renderer/yedek.js'); assert.match(y, /zayifIzler: \{ clean: cleanList\(\(x\) => isStr\(x\.konu\) && isStr\(x\.tur\) && typeof x\.ts === 'number'\), merge: mergeList\(\(x\) => `\$\{x\.konu\}\|\$\{x\.tur\}\|\$\{x\.ts\}`, 200\) \}/);
  const h = sayfaAc(); const YEDEK = h.run('YEDEK');
  const b = YEDEK.mergeInto({ zayifIzler: [{ konu: 'Kur', tur: 'kisalt', ts: 1 }] }, { zayifIzler: [{ konu: 'Kur', tur: 'kisalt', ts: 1 }, { konu: 'KDV-1', tur: 'duzelt', ts: 2 }, { konu: 5 }], provaHistory: [{ id: 'kdv1', score: 80, ts: 3, hiz: 130, dolgu: 2 }] });
  assert.deepEqual(JSON.parse(JSON.stringify(b.zayifIzler)), [{ konu: 'Kur', tur: 'kisalt', ts: 1 }, { konu: 'KDV-1', tur: 'duzelt', ts: 2 }]); assert.equal(b.provaHistory[0].hiz, 130);
});

test('Zayıf Noktalar: liste ve grafik açılır; "Sor" o konudan soru getirir; "Zayıftan sor" soru seçimini değiştirir, kapalıyken eski kural geçerli', () => {
  const T = Date.UTC(2026, 11, 27, 9); const h = sayfaAc({ seed: { provaHistory: [['kdv1', 50, 3], ['kdv1', 58, 2], ['muhsgk', 95, 1]].map(([id, score, g]) => ({ id, score, pass: score >= 70, ts: T - g * GUN, dolgu: 5 })) } });
  h.el('provaBtn').click(); assert.notEqual(h.el('haritaBox').style.display, 'flex'); assert.equal(h.el('provaZayifBtn').getAttribute('aria-pressed'), 'false');
  h.el('provaHaritaBtn').click(); assert.equal(h.el('haritaBox').style.display, 'flex'); assert.match(h.el('haritaHead').textContent, /^1 zayıf · 0 gelişiyor · 1 hazır · \d+ denenmedi$/);
  const satirlar = h.el('haritaList').querySelectorAll('.harita-satir'); assert.ok(satirlar.length > 20);
  assert.equal(satirlar[0].querySelector('.harita-konu').textContent, 'KDV-1'); assert.equal(satirlar[0].querySelector('.harita-durum').textContent, 'zayıf'); assert.equal(satirlar[0].querySelector('.harita-dolu').style.width, '54%');
  assert.match(satirlar[0].querySelector('.harita-ayrinti').textContent, /^son 2 prova ort\. 54 · 2 prova · dolgu %5$/);
  const hazir = satirlar.find((s) => s.querySelector('.harita-konu').textContent === 'Bordro ve MUHSGK'); assert.match(hazir.querySelector('.harita-ayrinti').textContent, /tekrar: \d gün sonra/);
  assert.ok(h.el('haritaGrafik').querySelector('svg'), 'son provaların grafiği');
  hazir.querySelector('.harita-sor').click(); assert.match(h.el('provaQ').textContent, /^\[Bordro ve MUHSGK\]/); assert.equal(h.el('provaTopic').value, 'Bordro ve MUHSGK');
  // Soru seçimi: kapalıyken eski ağırlık (3 / 2 / 1), açıkken zayıf konu öne geçer
  h.el('provaTopic').value = ''; const say = () => h.run("(() => { let r = 0.0005; const eski = Math.random; Math.random = () => { r = (r + 0.618034) % 1; return r; }; let n = 0; for (let i = 0; i < 600; i++) if (provaPick('').id === 'kdv1') n++; Math.random = eski; return n; })()");
  assert.equal(h.run('provaAgirlik({ konu: "KDV-1" })'), undefined); const once = say();
  h.el('provaZayifBtn').click(); assert.equal(h.el('provaZayifBtn').getAttribute('aria-pressed'), 'true'); assert.equal(h.db.provaZayifOncelik, true); assert.equal(h.run('provaAgirlik({ konu: "KDV-1" })'), 80);
  const sonra = say(); assert.ok(sonra > once * 4 && sonra > 100, `zayıf konu: 600 seçimde ${once} → ${sonra}`);
  h.el('provaZayifBtn').click(); assert.equal(h.db.provaZayifOncelik, false); assert.equal(say(), once, 'kapatınca eski seçim birebir');
  // Puanlayınca açık liste güncellenir
  h.el('provaTopic').value = 'KDV-1'; h.el('provaNextBtn').click(); yaz(h, 'KDV-1 beyannamesi takip eden ayın yirmi sekizine kadar verilir, 391 ve 191 karşılaştırılır.'); h.el('provaScoreBtn').click();
  assert.match(h.el('haritaList').querySelectorAll('.harita-satir')[0].querySelector('.harita-ayrinti').textContent, /3 prova/);
});

test('Canlı izler: "Kısalt" ve elle düzeltme yalnız konuyu ve zamanı kaydeder; konusu bulunamayan soru kaydedilmez; haritada görünür', () => {
  const h = sayfaAc();
  assert.equal(h.run("zayifIz('kisalt', 'Kur değerlemesini dönem sonunda nasıl yaparsın?')"), true); assert.equal(h.run("zayifIz('duzelt', 'Zor bir müşteriyle yaşadığın bir durumu anlatır mısın?')"), true);
  assert.equal(h.run("zayifIz('kisalt', 'Bugün hava nasıl?')"), false); assert.equal(h.run("zayifIz('sil', 'Kur değerlemesi nedir?')"), true, 'tür temizlikte atılır');
  assert.deepEqual(h.db.zayifIzler.map((x) => [x.konu, x.tur, typeof x.ts, Object.keys(x).length]), [['Kur Değerlemesi', 'kisalt', 'number', 3], ['Davranışsal (STAR)', 'duzelt', 'number', 3]]);
  assert.ok(!JSON.stringify(h.db.zayifIzler).includes('müşteri'), 'soru metni kaydedilmez');
  assert.deepEqual(JSON.parse(JSON.stringify(h.run('zayifHarita()'))).slice(0, 2).map((s) => [s.konu, s.durum, s.canli]).sort(), [['Davranışsal (STAR)', 'zayif', 1], ['Kur Değerlemesi', 'zayif', 1]]);
  const app = src('renderer/app.js');
  assert.match(app, /if \(action === 'shorten' && typeof window !== 'undefined'\) window\.zayifIz\?\.\('kisalt', q\);/); assert.match(app, /window\.zayifIz\?\.\('duzelt', questionText\);/); assert.equal((app.match(/zayifIz\?\.\(/g) || []).length, 2);
});

test('Kırmızı çizgiler: yeni dosyalarda innerHTML / eval / ağ yok; betik sırası, test zinciri ve PWA kabuğu doğru', () => {
  for (const f of ['renderer/prova_olcum.js', 'renderer/prova_akis.js']) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function\(|document\.write|\bfetch\(|XMLHttpRequest|WebSocket|geminiRequest|bridge\.invoke/.test(src(f)), f);
  assert.doesNotMatch(src('renderer/prova_olcum.js'), /\b(?:document|window|store|bridge)\b\s*[.(]/, 'saf mantık');
  const html = src('index.html'); const s = (ad) => html.indexOf(`<script src="renderer/${ad}.js">`);
  assert.ok(s('ozellikler') > 0 && s('ozellikler') < s('prova_olcum') && s('prova_olcum') < s('prova_akis') && s('prova_akis') < s('yedek'));
  assert.ok(!/<script(?![^>]*src=)|\son\w+="/.test(html)); for (const id of ['provaHaritaBtn', 'haritaBox', 'haritaHead', 'haritaGrafik', 'haritaList', 'provaZayifBtn']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(JSON.parse(src('package.json')).scripts.posttest, /node test\/prova_olcum\.test\.js/);
  const { scriptList } = require('../scripts/build-pwa.js'); const l = scriptList(html); assert.ok(l.includes('renderer/prova_olcum.js') && l.includes('renderer/prova_akis.js'));
  // Dosya yüklenmese de prova çalışır: isteğe bağlı çağrılar atlanır
  const h = sayfaAc(); h.run('window.provaOlcumKaydi = undefined; window.provaAgirlik = undefined; window.zayifIz = undefined'); sor(h); yaz(h, 'KDV-1 beyannamesi takip eden ayın yirmi sekizine kadar verilir.'); h.el('provaScoreBtn').click();
  assert.deepEqual(Object.keys(h.db.provaHistory.at(-1)).sort(), ['id', 'pass', 'score', 'ts']);
});
