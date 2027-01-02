'use strict';
// Terim kartları (renderer/kart.js): sözlük, desteler, aralıklı tekrar, şema, yedek, senkron, silme izi, ekran ve sesli komut. Ağ yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const K = require('../renderer/kart.js'); const KON = require('../renderer/konusma.js'); const V = require('../renderer/veri.js'); const Y = require('../renderer/yedek.js'); const L = require('../renderer/silme.js'); const S = require('../renderer/senkron.js'); const KOMUT = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const an = Date.parse('2026-12-29T09:00:00+03:00'); const BUGUN = '2026-12-29';
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const alan = (k, ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select, textarea'); const sec = (h, e, v) => { e.value = v; e.ates('change'); h.ilerlet(5); };

/* ================= 1) Sözlük ve desteler ================= */
test('Sözlük: kimlikler tekil ve kalıcı biçimde, her terimin iki dili ve kategorisi var; oran, had ve tarih içermez; okunuş tek kaynaktan gelir', () => {
  assert.ok(K.SOZLUK.length >= 130, String(K.SOZLUK.length)); assert.equal(new Set(K.SOZLUK.map((x) => x[0])).size, K.SOZLUK.length); assert.equal(new Set(K.SOZLUK.map((x) => x[2])).size, K.SOZLUK.length, 'Türkçe terim tekrar etmez'); assert.equal(new Set(K.SOZLUK.map((x) => x[3])).size, K.SOZLUK.length, 'İngilizce karşılık tekrar etmez');
  for (const [id, kat, tr, en] of K.SOZLUK) { assert.match(id, /^[a-z0-9]{2,24}$/, id); assert.ok(Object.hasOwn(K.KATEGORI, kat), `${id}: ${kat}`); assert.ok(tr.length >= 3 && en.length >= 3 && tr !== en || /^(?:EBITDA|FAVÖK)$/.test(tr), id); assert.ok(!/[%₺]|\bTL\b|\b(?:19|20)\d\d\b/.test(`${tr} ${en}`), `${id}: sözlükte oran, tutar ya da yıl olmaz`); assert.ok(!/\d/.test(`${tr} ${en}`.replace('KDV-2', '')), `${id}: rakam yok`); }
  for (const kat of Object.keys(K.KATEGORI)) assert.ok(K.terimler(kat).length >= 8, kat); assert.equal(K.terimler('').length, K.SOZLUK.length); assert.equal(K.terimler('vergi').every((x) => x.kategori === 'vergi' && /^t:[a-z0-9]+$/.test(x.anahtar)), true);
  // Adayın telaffuz kartındaki her terim (konusma.js OKUNUS) sözlükte bir kartta karşılık bulur; okunuş buradan değil oradan gelir
  const okunan = new Set(K.terimler().flatMap((x) => K.yuzler(x).okunus.map((o) => o.terim))); for (const [terim] of KON.OKUNUS) if (terim !== 'prioritize') assert.ok(okunan.has(terim), terim);
  assert.doesNotMatch(src('renderer/kart.js'), /vit-HOL|rekınsili|TRA-yıl/, 'okunuş listesi kopyalanmaz'); const m = K.yuzler(K.terimler().find((x) => x.anahtar === 't:mutabakat')); assert.deepEqual(m.okunus, [{ terim: 'reconciliation', okunus: 'rekınsilieyşın', vurgulu: 're-kın-si-li-EY-şın' }]);
});
test('Yüzler ve yazılı cevap denetimi: yön değişir; ayraç içi ikinci söyleyiş, büyük-küçük harf ve Türkçe harf farkı kabul edilir; boş cevap denetlenmez', () => {
  const t = K.terimler().find((x) => x.anahtar === 't:ertelenmisgelir'); const a = K.yuzler(t, 'tr-en'); const b = K.yuzler(t, 'en-tr');
  assert.deepEqual([a.on, a.arka, a.oku, a.kaynak], ['Peşin tahsil edilen (ertelenmiş) gelir', 'Deferred income (unearned revenue)', 'Deferred income', 'Muhasebe']); assert.deepEqual([b.on, b.arka, b.oku], ['Deferred income (unearned revenue)', 'Peşin tahsil edilen (ertelenmiş) gelir', 'Deferred income'], 'sesli okunan hep İngilizce terimdir');
  for (const y of ['deferred income', 'Deferred Income', ' UNEARNED revenue ', 'Deferred income (unearned revenue)', 'deferred-income']) assert.equal(K.kontrol(y, a.arka), true, y); for (const y of ['deferred', 'income deferred', 'accrued income']) assert.equal(K.kontrol(y, a.arka), false, y);
  assert.equal(K.kontrol('', a.arka), null); assert.equal(K.kontrol('   ', a.arka), null); assert.equal(K.kontrol('pesin tahsil edilen gelir', 'Peşin tahsil edilen gelir'), true, 'Türkçe harf farkı'); assert.equal(K.kontrol('accounts receivable', 'Trade receivables (accounts receivable)'), true);
  const z = K.yuzler({ deste: 'zayif', on: 'Soru?', arka: 'İpucu', kaynak: 'KDV-1' }); assert.deepEqual([z.on, z.arka, z.kaynak, z.okunus], ['Soru?', 'İpucu', 'KDV-1', []]);
});
test('Desteler: kategori süzer, bilinmeyen kategori bütün sözlüktür; soru anahtarı metinden türer ve kalıcıdır', () => {
  assert.deepEqual(Object.keys(K.DESTE), ['terim', 'kendi', 'zayif']); assert.equal(K.deste('terim', {}, { kategori: 'bordro' }).length, K.terimler('bordro').length); assert.equal(K.deste('terim', {}, { kategori: 'uydurma' }).length, K.SOZLUK.length); assert.deepEqual(K.deste('kendi', {}), []);
  assert.equal(K.ozet('abc'), K.ozet('abc')); assert.notEqual(K.ozet('abc'), K.ozet('abd')); assert.match(K.ozet('ş'), /^[0-9a-f]{8}$/);
});
test('Kendi kartları: iki yüz zorunlu, aynı ön yüz iki kez eklenmez, en çok 300 kart; kimliksiz ve bozuk kayıt desteye girmez', () => {
  assert.throws(() => K.kartTemiz({ on: '', arka: 'x' }), /ön yüzünü/); assert.throws(() => K.kartTemiz({ on: 'x', arka: '  ' }), /arka yüzünü/); assert.throws(() => K.kartKaydet([], { on: 'a', arka: 'b' }, 1), /kimliği/); assert.throws(() => K.kartKaydet([], { id: '__proto__', on: 'a', arka: 'b' }, 1), /kimliği/);
  let l = K.kartKaydet([], { id: 'c1', on: '  Amortisman   yöntemleri? ', arka: 'Normal\nAzalan bakiyeler' }, 5); assert.deepEqual(l, [{ id: 'c1', on: 'Amortisman yöntemleri?', arka: 'Normal\nAzalan bakiyeler', ts: 5 }]); assert.throws(() => K.kartKaydet(l, { id: 'c2', on: 'AMORTİSMAN yöntemleri', arka: 'x' }, 6), /zaten var/);
  l = K.kartKaydet(l, { id: 'c1', on: 'Amortisman yöntemleri?', arka: 'Yeni cevap' }, 9); assert.deepEqual([l.length, l[0].arka, l[0].ts], [1, 'Yeni cevap', 9]); let cok = []; for (let i = 0; i < K.EN_COK; i++) cok = K.kartKaydet(cok, { id: `c${i}`, on: `Soru ${i}`, arka: 'c' }, 1); assert.throws(() => K.kartKaydet(cok, { id: 'yeni', on: 'Fazla', arka: 'c' }, 1), /En çok 300/);
  assert.deepEqual(K.kendi([{ id: 'c1', on: 'A', arka: 'B' }, { id: 'kötü id', on: 'A', arka: 'B' }, { id: 'c3', on: '', arka: 'B' }, null]), [{ anahtar: 'k:c1', deste: 'kendi', on: 'A', arka: 'B' }]); assert.equal(K.kartTemiz({ on: 'x'.repeat(900), arka: 'y'.repeat(900) }).on.length, 300);
});

/* ================= 2) Aralıklı tekrar ================= */
test('Leitner: bilinen kart bir üst kutuya çıkar ve 1, 2, 4, 8, 16 gün sonra sorulur; "emin değilim" kutuyu korur, "bilemedim" 1. kutuya indirir; ikisi de yarın gelir', () => {
  let e = null; const gunler = []; for (let i = 0; i < 7; i++) { e = K.puanla(e, 'bildim', BUGUN, an + i); gunler.push([e.k, e.son, e.n]); }
  assert.deepEqual(gunler, [[1, '2026-12-30', 1], [2, '2026-12-31', 2], [3, '2027-01-02', 3], [4, '2027-01-06', 4], [5, '2027-01-14', 5], [5, '2027-01-14', 6], [5, '2027-01-14', 7]]); assert.deepEqual(K.ARALIK.slice(1), [1, 2, 4, 8, 16]);
  assert.deepEqual(K.puanla({ k: 4, son: BUGUN, n: 9, ts: 1 }, 'zor', BUGUN, 7), { k: 4, son: '2026-12-30', n: 10, ts: 7 }); assert.deepEqual(K.puanla({ k: 4, son: BUGUN, n: 9, ts: 1 }, 'bilemedim', BUGUN, 7), { k: 1, son: '2026-12-30', n: 10, ts: 7 }); assert.deepEqual(K.puanla(null, 'zor', BUGUN, 7), { k: 1, son: '2026-12-30', n: 1, ts: 7, ilk: BUGUN }, 'yeni kartın ilk sorulduğu gün yazılır');
  assert.deepEqual(K.puanla({ k: 9, son: 'bozuk' }, 'bildim', '2027-02-28', 1), { k: 1, son: '2027-03-01', n: 1, ts: 1, ilk: '2027-02-28' }, 'bozuk kayıt yeni kart sayılır; ay sonu doğru geçilir'); assert.throws(() => K.puanla(null, 'uydurma', BUGUN, 1), /geçersiz/); assert.throws(() => K.puanla(null, 'bildim', '29.12.2026', 1), /Tarih/);
  const m = K.ilerlemeKoy({ 't:mizan': { k: 2, son: BUGUN, n: 1, ts: 1 }, 'x:kötü': { k: 1, son: BUGUN }, 't:__proto__': { k: 1, son: BUGUN }, 't:a': { k: 7, son: BUGUN }, 't:b': { k: 1, son: 'yarın' } }, 's:0a1b2c3d', K.puanla(null, 'bildim', BUGUN, 5)); assert.deepEqual(Object.keys(m).sort(), ['s:0a1b2c3d', 't:mizan']); assert.throws(() => K.ilerlemeKoy({}, 'kötü anahtar', { k: 1, son: BUGUN }), /anahtarı/);
  let cok = {}; for (let i = 0; i < K.EN_COK_ILERLEME + 30; i++) cok[`t:k${i}`] = { k: 1, son: BUGUN, n: 1, ts: i + 1 }; cok = K.ilerlemeTemiz(cok); assert.equal(Object.keys(cok).length, K.EN_COK_ILERLEME); assert.ok(!cok['t:k0'] && cok[`t:k${K.EN_COK_ILERLEME + 29}`], 'sınır aşılınca en eski değerlendirme düşer');
});
test('Günlük yeni kart payı güne aittir: bugün başlanan kartlar paydan düşer; sekme ya da uygulama yeniden açılınca yeniden 10 yeni kart gelmez', () => {
  const l = K.terimler(); let il = {}; const ilk = K.sira(l, il, BUGUN); assert.equal(ilk.length, 10);
  // 4 kart çalışıldı: 3 bildim, 1 bilemedim
  ilk.slice(0, 4).forEach((x, i) => { il = K.ilerlemeKoy(il, x.anahtar, K.puanla(null, i === 3 ? 'bilemedim' : 'bildim', BUGUN, an + i)); }); assert.equal(il[ilk[0].anahtar].ilk, BUGUN);
  const sonra = K.sira(l, il, BUGUN); assert.equal(sonra.length, 6, 'kalan pay 10 − 4'); assert.deepEqual(sonra.map((x) => x.anahtar), ilk.slice(4).map((x) => x.anahtar), 'kalan yeni kartlar aynı sırayla');
  // 10'u da çalışılınca bugün yeni kart kalmaz; ertesi gün pay yenilenir ve dünküler vadesi gelmiş olarak başa geçer
  ilk.slice(4).forEach((x, i) => { il = K.ilerlemeKoy(il, x.anahtar, K.puanla(null, 'bildim', BUGUN, an + 10 + i)); }); assert.deepEqual(K.sira(l, il, BUGUN), []);
  const yarin = K.sira(l, il, '2026-12-30'); assert.equal(yarin.length, 20); assert.deepEqual([yarin.slice(0, 10).every((x) => il[x.anahtar]), yarin.slice(10).every((x) => !il[x.anahtar])], [true, true], 'önce dünün 10 kartı, sonra 10 yeni');
  // İkinci değerlendirme "ilk" gününü değiştirmez
  const e = K.puanla(il[ilk[0].anahtar], 'bildim', '2026-12-30', an + 99); assert.deepEqual([e.ilk, e.k, e.n], [BUGUN, 2, 2]);
  // Eski kayıt ("ilk" alanı yok): bugün bir kez değerlendirilmişse bugün başlamış sayılır; önceki gün değerlendirilen ya da ikinci kez sorulan sayılmaz
  const eski = { [l[0].anahtar]: { k: 1, son: '2026-12-30', n: 1, ts: an }, [l[1].anahtar]: { k: 2, son: '2027-01-05', n: 1, ts: an - 2 * 86400000 }, [l[2].anahtar]: { k: 2, son: '2027-01-05', n: 2, ts: an } }; assert.equal(K.sira(l, eski, BUGUN).length, 9);
  // Pay destenin kendi kartlarıyla sayılır: başka destede bugün başlanan kart bu desteyi azaltmaz
  assert.equal(K.sira(l, { 'k:c1': K.puanla(null, 'bildim', BUGUN, an) }, BUGUN).length, 10);
  // Şema alanı korur, bozuk değeri atar (ekran ve depo doğrulayıcısı aynı sonucu verir)
  const ham = { 't:a': { k: 1, son: BUGUN, n: 1, ts: 5, ilk: BUGUN, fazla: 1 }, 't:b': { k: 1, son: BUGUN, n: 1, ts: 5, ilk: 'dün' } }; const temiz = { 't:a': { k: 1, son: BUGUN, n: 1, ts: 5, ilk: BUGUN }, 't:b': { k: 1, son: BUGUN, n: 1, ts: 5 } };
  assert.deepEqual(K.ilerlemeTemiz(ham), temiz); assert.deepEqual(V.clean('kartIlerleme', ham), temiz);
  const sifir = K.sifirla({ 't:a': temiz['t:a'] }, [{ anahtar: 't:a' }], BUGUN, 9); assert.deepEqual(sifir['t:a'], { k: 1, son: BUGUN, n: 0, ts: 9 }, 'sıfırlanan kart yeni sayılmaz: bugün vadesi gelmiş olarak sorulur');
});
test('Günün sırası: önce vadesi gelenler (en eski vade, sonra en alt kutu), sonra sınırlı sayıda yeni kart; sıra gün içinde sabittir, günden güne değişir', () => {
  const l = K.terimler(); const il = { 't:mizan': { k: 3, son: '2026-12-20', n: 3, ts: 1 }, 't:yevmiye': { k: 1, son: '2026-12-29', n: 1, ts: 1 }, 't:tahakkuk': { k: 2, son: '2026-12-20', n: 2, ts: 1 }, 't:stok': { k: 5, son: '2027-01-10', n: 5, ts: 1 } };
  const s = K.sira(l, il, BUGUN, { yeni: 5, adet: 20 }); assert.deepEqual(s.slice(0, 3).map((x) => x.anahtar), ['t:tahakkuk', 't:mizan', 't:yevmiye']); assert.equal(s.length, 8); assert.ok(!s.some((x) => x.anahtar === 't:stok'), 'vadesi gelmeyen sorulmaz');
  assert.deepEqual(K.sira(l, il, BUGUN, { yeni: 5 }).map((x) => x.anahtar), s.map((x) => x.anahtar), 'aynı gün aynı sıra'); assert.notDeepEqual(K.sira(l, il, '2026-12-30', { yeni: 5 }).slice(-5).map((x) => x.anahtar), s.slice(-5).map((x) => x.anahtar), 'ertesi gün yeni kartlar değişir');
  assert.equal(K.sira(l, {}, BUGUN).length, 10, 'varsayılan: günde 10 yeni kart'); assert.equal(K.sira(l, {}, BUGUN, { yeni: 50, adet: 20 }).length, 20); assert.equal(K.sira(l, il, BUGUN, { yeni: 0 }).length, 3); assert.deepEqual(K.sira([], {}, BUGUN), []);
  const d = K.durum(l, { ...il, 't:kdv': { k: 4, son: '2027-01-02', n: 4, ts: an } }, BUGUN); assert.deepEqual([d.toplam, d.yeni, d.vadesi, d.calisilan, d.ogrenilen, d.kutu], [l.length, l.length - 5, 3, 1, 2, [1, 1, 1, 1, 1]]);
  const sifir = K.sifirla(il, l.slice(0, 3), BUGUN, 99); assert.deepEqual(sifir['t:mizan'], { k: 1, son: BUGUN, n: 0, ts: 99 }); assert.deepEqual(sifir['t:stok'], il['t:stok'], 'destede olmayan karta dokunulmaz'); assert.equal(Object.keys(sifir).length, 4, 'kayıt silinmez: öbür cihazdaki eski ilerleme geri gelmesin');
  assert.deepEqual(Object.keys(K.buda({ 'k:c1': { k: 1, son: BUGUN }, 'k:c2': { k: 1, son: BUGUN }, 't:mizan': { k: 1, son: BUGUN } }, [{ id: 'c1' }])).sort(), ['k:c1', 't:mizan']);
});

/* ================= 3) Şema, yedek, senkron, silme izi ================= */
test('Depo şeması, yedek ve senkron: kartlar ve ilerleme temizlenir, biçim 6 ile taşınır, en yeni değerlendirme kazanır; silinen kart öbür cihazdan geri gelmez', () => {
  assert.deepEqual(V.clean('kartlar', [{ id: 'c1', on: 'A', arka: 'B', ts: 5, fazla: 1 }, { id: 'kötü id', on: 'A', arka: 'B' }, { id: 'c3', on: '  ', arka: 'B' }, { id: 'constructor', on: 'A', arka: 'B' }, 'x']), [{ id: 'c1', on: 'A', arka: 'B', ts: 5 }]);
  assert.deepEqual(V.clean('kartIlerleme', { 't:mizan': { k: 3, son: '2027-01-02', n: 4, ts: 9, x: 1 }, 'k:c1': { k: 1, son: '2026-12-30' }, 't:a': { k: 6, son: '2027-01-02' }, 't:b': { k: 1, son: 'x' }, 'q:c': { k: 1, son: '2027-01-02' }, 'z:1a2b3c4d': { k: 2, son: '2027-01-03', n: 1, ts: 5 }, 'z:__proto__': { k: 1, son: '2027-01-02' }, 't:__proto__': { k: 1, son: '2027-01-02' }, 't:k': { k: 1.5, son: '2027-01-02' } }), { 't:mizan': { k: 3, son: '2027-01-02', n: 4, ts: 9 }, 'z:1a2b3c4d': { k: 2, son: '2027-01-03', n: 1, ts: 5 }, 'k:c1': { k: 1, son: '2026-12-30', n: 0, ts: 0 } }); // z: zayıf konular destesi
  const A = { kartlar: [{ id: 'c1', on: 'Soru 1', arka: 'Cevap 1', ts: 1 }, { id: 'c2', on: 'Soru 2', arka: 'Cevap 2', ts: 1 }], kartIlerleme: { 't:mizan': { k: 2, son: '2026-12-31', n: 2, ts: 10 }, 'k:c2': { k: 1, son: '2026-12-30', n: 1, ts: 5 } } };
  const yedek = Y.create(A); assert.equal(JSON.parse(yedek).bicim, 6); assert.match(Y.summary(Y.parse(yedek).veri), /2 kart/); assert.equal(JSON.parse(Y.create({ kartIlerleme: A.kartIlerleme })).bicim, 6, 'yalnız ilerleme de yeni biçimdir'); assert.equal(JSON.parse(Y.create({ cvText: 'x', kartlar: [], kartIlerleme: {} })).bicim, 1);
  assert.equal(JSON.parse(Y.create({ mukellefler: [{ id: 'm1', ad: 'Kaya', ts: 1 }] })).bicim, 5, 'eski biçimler değişmedi'); assert.throws(() => Y.parse(JSON.stringify({ uygulama: 'CopilotPRO', tur: 'yedek', bicim: 7, veri: { kartlar: A.kartlar } })), /daha yeni bir sürümle/); assert.ok(Y.KEYS.includes('kartlar') && Y.KEYS.includes('kartIlerleme'));
  const m = Y.mergeInto({ kartlar: [{ id: 'c1', on: 'Soru 1 yeni', arka: 'C', ts: 9 }, { id: 'c3', on: 'Soru 3', arka: 'C', ts: 1 }], kartIlerleme: { 't:mizan': { k: 5, son: '2027-01-20', n: 6, ts: 50 }, 't:stok': { k: 1, son: '2026-12-30', n: 1, ts: 1 } } }, Y.parse(yedek).veri);
  assert.deepEqual(m.kartlar.map((x) => [x.id, x.on]).sort(), [['c1', 'Soru 1 yeni'], ['c2', 'Soru 2'], ['c3', 'Soru 3']], 'aynı kimlikte en yeni kayıt'); assert.deepEqual(m.kartIlerleme['t:mizan'], { k: 5, son: '2027-01-20', n: 6, ts: 50 }, 'en son değerlendirme kalır'); assert.deepEqual(Object.keys(m.kartIlerleme).sort(), ['k:c2', 't:mizan', 't:stok']);
  const dolu = Array.from({ length: 300 }, (_, i) => ({ id: `d${i}`, on: `S${i}`, arka: 'c', ts: 1 })); assert.throws(() => Y.mergeInto({ kartlar: dolu }, Y.parse(yedek).veri), /300 sınırını aşıyor/);
  // Silme izi: A'da c2 silinir; B'de hâlâ durur; birleştirince geri gelmez ve ilerlemesi de düşer
  const iz = L.izle(A, { kartlar: [A.kartlar[0]] }, 1000); assert.deepEqual(iz, { 'c:c2': { ts: 1000 } }); assert.ok(L.TURLER.includes('kartlar')); assert.deepEqual(V.clean('silinenler', { 'c:c2': { ts: 5 }, 'z:x': { ts: 8 } }), { 'c:c2': { ts: 5 } });
  const A2 = { kartlar: [A.kartlar[0]], kartIlerleme: K.buda(A.kartIlerleme, [A.kartlar[0]]), silinenler: iz }; const paket = S.icerikOku(S.icerik(A2, Object.keys(S.KAPSAM), { now: new Date(2000) })); assert.deepEqual(paket.bolumler, ['kart']); assert.deepEqual(S.KAPSAM.kart[1], ['kartlar', 'kartIlerleme']);
  const y = S.yama(A, paket, 'birlestir', 3000); assert.deepEqual([y.kartlar.map((x) => x.id), Object.keys(y.kartIlerleme)], [['c1'], ['t:mizan']]); const sonra = S.yama({ ...A, kartlar: [...A.kartlar.slice(0, 1), { ...A.kartlar[1], ts: 5000 }] }, paket, 'birlestir', 6000); assert.deepEqual(sonra.kartlar.map((x) => x.id), ['c1', 'c2'], 'silindikten sonra değişen kart kalır');
});

/* ================= 4) Ekran ================= */
test('Kart ekranı: arka yüz açılmadan puan verilmez; yazılan cevap denetlenir; puan depoya yazılır, bilinmeyen kart oturumun sonuna döner (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); assert.ok(h.run("MODUL.ac('prova','kart')")); const k = h.el('bolum_kart'); assert.equal(h.el('alt_kart').textContent, 'Kartlar'); assert.match(k.textContent, /Bugün sorulacak10/); assert.match(k.textContent, new RegExp(`Yeni${K.SOZLUK.length}`));
    const on = () => k.querySelector('.kt-on').textContent; const ilk = on(); const kart = K.terimler().find((x) => x.tr === ilk); assert.ok(kart, ilk); assert.equal(k.querySelector('.kt-arka'), null); assert.equal(h.dugme(k, 'Bildim'), undefined, 'arka yüz açılmadan değerlendirme düğmesi yok');
    assert.equal(h.run("KART_ISLEM.puanla('bildim')"), false); assert.match(h.toast(), /Önce arka yüzü göster/); assert.equal(h.db.kartIlerleme, undefined);
    const g = alan(k, 'Cevabını yaz'); g.value = kart.en.replace(/\s*\(.*$/, '').toUpperCase(); g.ates('input'); h.dugme(k, 'Arka Yüzü Göster').click(); assert.equal(k.querySelector('.kt-arka').textContent, kart.en); assert.match(k.textContent, /✓ Yazdığın cevap doğru/);
    h.dugme(k, 'Bildim').click(); assert.deepEqual(h.db.kartIlerleme[kart.anahtar], { k: 1, son: '2026-12-28', n: 1, ts: h.db.kartIlerleme[kart.anahtar].ts, ilk: '2026-12-27' }); assert.notEqual(on(), ilk); assert.match(k.textContent, /Bugün sorulacak9/); assert.match(k.textContent, /Bugün çalışılan1/);
    // Yanlış yazılan cevap uyarılır; "Bilemedim" kartı 1. kutuya yazar ve bu oturumun sonuna ekler
    const ikinci = on(); const g2 = alan(k, 'Cevabını yaz'); g2.value = 'yanlış cevap'; g2.ates('input'); g2.ates('keydown', { key: 'Enter' }); assert.match(k.textContent, /⚠ Yazdığın: "yanlış cevap"/); h.dugme(k, 'Bilemedim').click(); assert.equal(h.run('KART_ISLEM.durum().kalan'), 9, 'kart sona eklendi');
    for (let i = 0; i < 8; i++) { h.dugme(k, 'Arka Yüzü Göster').click(); h.dugme(k, 'Emin Değilim').click(); } assert.equal(on(), ikinci, 'bilinmeyen kart oturum sonunda yeniden gelir'); h.dugme(k, 'Arka Yüzü Göster').click(); h.dugme(k, 'Bildim').click();
    assert.match(k.textContent, /Bugünlük bu destede sorulacak kart kalmadı/); assert.equal(Object.keys(h.db.kartIlerleme).length, 10); assert.equal(h.db.kartIlerleme[K.terimler().find((x) => x.tr === ikinci).anahtar].k, 2);
    // Yön ve kategori: İngilizce → Türkçe'de ön yüz İngilizcedir; kategori süzer ve cihazda saklanır
    sec(h, alan(k, 'Kategori'), 'bordro'); assert.equal(h.db.kartAyar.kategori, 'bordro'); assert.ok(K.terimler('bordro').some((x) => x.tr === on())); sec(h, alan(k, 'Yön'), 'en-tr'); assert.ok(K.terimler('bordro').some((x) => x.en === on())); assert.match(k.querySelector('.kt-ust').textContent, /Bordro/);
    // Sıfırlama iki tıkla: kayıtlar silinmez, 1. kutuya ve bugüne çekilir
    sec(h, alan(k, 'Kategori'), ''); const sifir = k.querySelectorAll('button').find((b) => b.textContent === 'İlerlemeyi Sıfırla'); sifir.click(); assert.equal(sifir.textContent, 'Emin?'); sifir.click(); assert.match(h.toast(), /başa alındı/); assert.ok(Object.values(h.db.kartIlerleme).every((e) => e.k === 1 && e.n === 0 && e.son === '2026-12-27')); assert.equal(Object.keys(h.db.kartIlerleme).length, 10);
  }
});
test('Kendi kartları ekranı: kart eklenir, düzenlenir, iki tıkla silinir; silinen kartın ilerlemesi ve izi de gider; kaldırılan deste tercihi terimlerle açılır', async () => {
  for (const mobil of [false, true]) {
    // Eski sürümden kalan tercih ve ilerleme: kaldırılmış deste terimlerle açılır, ilerleme kaydı silinmez
    const h = sayfaAc({ mobil, seed: { kartAyar: { deste: 'soru' }, kartIlerleme: { 's:0a1b2c3d': { k: 2, son: '2027-01-02', n: 3, ts: 5 } } } }); assert.ok(h.run("MODUL.ac('prova','kart')")); const k = h.el('bolum_kart'); assert.equal(alan(k, 'Deste').value, 'terim'); assert.ok(K.terimler().some((x) => x.tr === k.querySelector('.kt-on').textContent));
    sec(h, alan(k, 'Deste'), 'kendi'); assert.match(k.textContent, /Henüz kendi kartın yok/); h.dugme(k, 'Kart Ekle').click(); h.dugme(k, 'Kartı Kaydet').click(); assert.match(h.toast(), /ön yüzünü/); alan(k, 'Ön yüz').value = 'Amortisman yöntemleri?'; alan(k, 'Arka yüz').value = 'Normal ve azalan bakiyeler'; h.dugme(k, 'Kartı Kaydet').click();
    assert.match(h.toast(), /Kart kaydedildi/); assert.equal(h.db.kartlar.length, 1); const id = h.db.kartlar[0].id; assert.match(id, /^c[a-z0-9]+$/); assert.equal(k.querySelector('.kt-on').textContent, 'Amortisman yöntemleri?'); h.dugme(k, 'Arka Yüzü Göster').click(); assert.equal(k.querySelector('.kt-arka').textContent, 'Normal ve azalan bakiyeler'); h.dugme(k, 'Bildim').click(); assert.equal(h.db.kartIlerleme[`k:${id}`].k, 1);
    h.dugme(k, 'Kart Ekle').click(); alan(k, 'Ön yüz').value = 'amortisman yöntemleri'; alan(k, 'Arka yüz').value = 'x'; h.dugme(k, 'Kartı Kaydet').click(); assert.match(h.toast(), /zaten var/); h.dugme(k, 'Formu Kapat').click();
    h.dugme(k, 'Kartı Düzenle').click(); alan(k, 'Arka yüz').value = 'Normal, azalan bakiyeler, kıst'; h.dugme(k, 'Kartı Kaydet').click(); assert.equal(h.db.kartlar[0].arka, 'Normal, azalan bakiyeler, kıst'); assert.equal(h.db.kartlar.length, 1);
    h.dugme(k, 'Kartı Düzenle').click(); const sil = k.querySelectorAll('button').find((b) => b.textContent === 'Kartı Sil'); sil.click(); sil.click(); assert.deepEqual(h.db.kartlar, []); assert.ok(!h.db.kartIlerleme[`k:${id}`], 'silinen kartın ilerlemesi de gider'); assert.ok(h.db.silinenler[`c:${id}`], 'silme izi yazıldı'); assert.deepEqual(Object.keys(h.db.kartIlerleme), ['s:0a1b2c3d'], 'öbür destelerin ilerlemesi durur');
  }
});
test('Sesle: "terim kartlarını aç", "arka yüzü göster", "bildim / bilemedim"; arka yüz görülmeden puan verilmez; sesli okuma İngilizce terimi okur, dinlerken okumaz', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); const okunan = []; h.ctx.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } }; h.ctx.speechSynthesis = { cancel() {}, getVoices: () => [{ lang: 'tr-TR' }, { lang: 'en-GB' }], speak: (u) => okunan.push([u.text, u.lang]) };
    const soyle = async (m) => { h.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(h, 2000); };
    assert.match(await soyle('bildim'), /Önce arka yüzü göster/, 'sekme açılır ama puan yazılmaz'); assert.ok(h.acik('provaPanel')); assert.equal(h.el('provaPanel').dataset.alt, 'kart'); assert.equal(h.db.kartIlerleme, undefined);
    const k = h.el('bolum_kart'); const ilk = k.querySelector('.kt-on').textContent; assert.match(await soyle('arka yüzü göster'), /Arka yüz açıldı/); assert.ok(k.querySelector('.kt-arka')); assert.match(await soyle('bildim'), /Bildim: sıradaki kart/); assert.equal(Object.values(h.db.kartIlerleme)[0].k, 1); assert.notEqual(k.querySelector('.kt-on').textContent, ilk);
    await soyle('terimin karşılığını göster'); assert.match(await soyle('bilemedim'), /Bilemedim: sıradaki kart/); await soyle('arka yüzü göster'); assert.match(await soyle('emin değilim'), /Emin değilim: sıradaki kart/); assert.equal(Object.keys(h.db.kartIlerleme).length, 3);
    const kart = K.terimler().find((x) => x.tr === k.querySelector('.kt-on').textContent); assert.match(await soyle('kartı sesli oku'), /Kart okunuyor/); assert.deepEqual(okunan.at(-1), [kart.en.replace(/\s*\([^)]*\)/g, ''), 'en-GB']);
    h.run('isListening = true'); const adet = okunan.length; assert.match(await soyle('kartı sesli oku'), /Dinleme sürerken sesli okunmaz/); assert.equal(okunan.length, adet); h.run('isListening = false');
    h.run('closePanels()'); assert.match(await soyle('terim kartlarını aç'), /Kartlar açıldı/); assert.equal(h.el('provaPanel').dataset.alt, 'kart');
  }
  for (const [soz, id, p] of [['Arka yüzü göster', 'kart.goster', {}], ['kartın arka tarafını aç', 'kart.goster', {}], ['Bildim', 'kart.puan', { d: 'bildim' }], ['bilemedim', 'kart.puan', { d: 'bilemedim' }], ['Emin değilim', 'kart.puan', { d: 'zor' }], ['terimi sesli oku', 'kart.oku', {}], ['flip the card', 'kart.goster', {}], ['Terim kartlarını aç', 'modul', { modul: 'kart' }]]) { const r = KOMUT.coz(soz); assert.deepEqual([r.adimlar[0].id, r.adimlar[0].p], [id, p], soz); }
  for (const [soz, id] of [['referansı göster', 'prova.referans'], ['soruyu sesli oku', 'prova.oku'], ['cevabımı puanla', 'prova.puanla'], ['son kartı sil', 'cevap.sil'], ['kartı kopyala', 'kopyala.cevap'], ['telaffuz kartını aç', 'bolum']]) assert.equal(KOMUT.coz(soz).adimlar[0].id, id, `${soz}: eski komut değişmedi`);
});

test('Sesle kendi kartı: "kart ekle", "kartı kaydet", "kendi kartımı düzenle", "kart formunu kapat" düğmelerle aynı işi yapar; yapılacak iş yoksa nedeni söylenir (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); const soyle = async (m) => { h.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(h, 2000); };
    assert.match(await soyle('kartı kaydet'), /Önce "Kart Ekle" ile formu aç/, 'form yokken kayıt yapılmaz'); assert.equal(h.el('provaPanel').dataset.alt, 'kart', 'komut sekmeyi kendi açar'); assert.match(await soyle('kart formunu kapat'), /Açık kart formu yok/); assert.match(await soyle('kendi kartımı düzenle'), /Yalnız kendi kartın düzenlenir/); assert.equal(h.db.kartlar, undefined);
    const k = h.el('bolum_kart'); assert.match(await soyle('kart ekle'), /Kart formu açıldı: iki yüzü yaz, sonra "kartı kaydet" de/); assert.ok(alan(k, 'Ön yüz') && alan(k, 'Arka yüz'));
    assert.match(await soyle('kartı kaydet'), /Kartın ön yüzünü yaz/, 'boş kart kaydedilmez'); assert.equal(h.db.kartlar, undefined); assert.ok(alan(k, 'Ön yüz'), 'form açık kalır');
    alan(k, 'Ön yüz').value = 'Reeskont nedir?'; alan(k, 'Arka yüz').value = 'Senetli alacak ve borcun bilanço günündeki değere indirgenmesi'; assert.match(await soyle('kartı kaydet'), /Kart kaydedildi/); assert.deepEqual(h.db.kartlar.map((x) => [x.on, x.arka]), [['Reeskont nedir?', 'Senetli alacak ve borcun bilanço günündeki değere indirgenmesi']]); assert.equal(h.db.kartAyar.deste, 'kendi');
    assert.equal(k.querySelector('.kt-on').textContent, 'Reeskont nedir?'); assert.match(await soyle('kendi kartımı düzenle'), /Kart düzenlemeye açıldı/); assert.equal(alan(k, 'Ön yüz').value, 'Reeskont nedir?'); alan(k, 'Arka yüz').value = 'İndirgenmiş değer'; assert.match(await soyle('yazdığım kartı sakla'), /Kart kaydedildi/); assert.deepEqual(h.db.kartlar.map((x) => x.arka), ['İndirgenmiş değer']); assert.equal(h.db.kartlar.length, 1, 'düzenleme yeni kart açmaz');
    assert.match(await soyle('yeni kart'), /Kart formu açıldı/); assert.match(await soyle('kart formunu kapat'), /Kart formu kapandı/); assert.ok(!k.querySelectorAll('label').some((l) => l.textContent.startsWith('Ön yüz')));
    // Düğmeler de aynı işlevi çağırır
    h.dugme(k, 'Kart Ekle').click(); assert.equal(h.run('KART_ISLEM.durum().form'), true); h.dugme(k, 'Formu Kapat').click(); assert.equal(h.run('KART_ISLEM.durum().form'), false); assert.equal(h.run('KART_ISLEM.formKapat()'), false);
  }
  for (const [soz, id, p] of [['Kart ekle', 'kart.form', { d: 'ekle' }], ['yeni terim kartı oluştur', 'kart.form', { d: 'ekle' }], ['Kartı kaydet', 'kart.form', { d: 'kaydet' }], ['Kendi kartımı düzenle', 'kart.form', { d: 'duzenle' }], ['terim kartını düzenle', 'kart.form', { d: 'duzenle' }], ['Kart formunu kapat', 'kart.form', { d: 'kapat' }], ['add card', 'kart.form', { d: 'ekle' }], ['save the card', 'kart.form', { d: 'kaydet' }], ['Kendi kartımı sil', 'kart.sil', {}], ['delete own card', 'kart.sil', {}], ['Kart ilerlemesini sıfırla', 'kart.sifirla', {}], ['deste ilerlemesini başa al', 'kart.sifirla', {}]]) { const r = KOMUT.coz(soz); assert.deepEqual([r.adimlar[0].id, r.adimlar[0].p], [id, p], soz); }
  for (const [soz, id] of [['son kartı sil', 'cevap.sil'], ['kartı düzenle', 'cevap.duzenle'], ['cevabı düzenle', 'cevap.duzenle'], ['formu temizle', 'beyan.temizle'], ['ayarları kaydet', 'ayar.kaydet'], ['kaydet', 'kaydet'], ['yazıyı sıfırla', 'yazi.ayarla'], ['sohbeti sıfırla', 'sohbet.temizle']]) assert.equal(KOMUT.coz(soz).adimlar[0].id, id, `${soz}: eski komut değişmedi`);
  for (const id of ['kart.sil', 'kart.sifirla']) { const k = KOMUT.KAYIT.find((x) => x.id === id); assert.deepEqual([k.risk, k.requiresConfirmation], ['yikici', true], id); } assert.deepEqual([KOMUT.KAYIT.find((x) => x.id === 'kart.form').risk, KOMUT.KAYIT.find((x) => x.id === 'kart.form').requiresConfirmation], ['guvenli', false]);
});
test('Sesle silme ve sıfırlama: onay kartın ve destenin adıyla sorulur; onaysız hiçbir şey silinmez; kart ya da deste o arada değiştiyse onay geçersizdir (bilgisayar ve telefon)', async () => {
  const KART = [{ id: 'c1', on: 'Reeskont nedir?', arka: 'İndirgeme', ts: 1 }, { id: 'c2', on: 'Şerefiye nedir?', arka: 'Satın alma fazlası', ts: 2 }];
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, seed: { kartlar: KART, kartAyar: { deste: 'kendi', yon: 'tr-en', kategori: '' } } }); const soyle = async (m) => { h.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(h, 2000); };
    const onayKarti = () => { const e = h.el('sesliKart'); return e.style.display === 'flex' ? e.textContent : ''; }; const kimlikler = () => h.db.kartlar.map((x) => x.id);
    // Sekme hiç açılmamışken de soru doğru kartla sorulur; onay gelmeden silinmez
    const ilk = await soyle('kendi kartımı sil'); const hedef = h.run('KART_ISLEM.durum().hedef'); const ad = KART.find((x) => x.id === hedef).on; assert.ok(ilk.includes(`"${ad}" kartın ve ilerlemesi silinecek. Onaylamak için`), ilk); assert.ok(onayKarti().includes(ad)); assert.deepEqual(kimlikler(), ['c1', 'c2']);
    assert.match(await soyle('vazgeç'), /Vazgeçildi/); assert.equal(onayKarti(), ''); assert.deepEqual(kimlikler(), ['c1', 'c2']); assert.match(await soyle('onayla'), /Onay bekleyen işlem yok/);
    // Soru sorulduktan sonra ekrandaki kart dokunarak değişirse onay öbür kartı silmez
    await soyle('kendi kartımı sil'); assert.ok(onayKarti().includes(ad), 'sekme kapalıyken de aynı kart sorulur'); assert.ok(h.run("MODUL.ac('prova','kart')")); const k = h.el('bolum_kart'); assert.equal(k.querySelector('.kt-on').textContent, ad, 'sekme açılınca ekrana gelen kart, sorulan karttır'); h.dugme(k, 'Arka Yüzü Göster').click(); h.dugme(k, 'Bildim').click(); assert.notEqual(h.run('KART_ISLEM.durum().hedef'), hedef); assert.match(await soyle('onayla'), /Onay başka kart içindi; o arada değişti\. Hiçbir şey yapılmadı/); assert.deepEqual(kimlikler(), ['c1', 'c2']);
    // Doğru akış: sor, onayla → kart, ilerlemesi ve izi
    const ikinci = h.run('KART_ISLEM.durum().hedef'); assert.match(await soyle('yazdığım kartı sil'), /kartın ve ilerlemesi silinecek/); assert.match(await soyle('silme işlemini onayla'), /Kart silindi/); assert.deepEqual(kimlikler(), [hedef]); assert.ok(h.db.silinenler[`c:${ikinci}`]); assert.ok(!h.db.kartIlerleme[`k:${ikinci}`]); assert.ok(h.db.kartIlerleme[`k:${hedef}`], 'öbür kartın ilerlemesi durur');
    // Sıfırlama: ilerleme yoksa sorulmaz; varsa destenin adı ve kart sayısıyla sorulur
    const b = sayfaAc({ mobil }); const de = async (m) => { b.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(b, 2000); };
    assert.match(await de('kart ilerlemesini sıfırla'), /Bu destede sıfırlanacak ilerleme yok/); assert.notEqual(b.el('sesliKart').style.display, 'flex'); await de('arka yüzü göster'); await de('bildim'); await de('arka yüzü göster'); await de('bilemedim'); const once = JSON.stringify(b.db.kartIlerleme);
    const soru = await de('kart ilerlemesini sıfırla'); assert.ok(soru.includes(`"${K.DESTE.terim}" destesinde 2 kartın ilerlemesi başa alınacak; kartlar silinmez.`), soru); assert.equal(JSON.stringify(b.db.kartIlerleme), once, 'onaysız değişmez');
    sec(b, alan(b.el('bolum_kart'), 'Kategori'), 'vergi'); assert.match(await de('onayla'), /Onay başka deste içindi; o arada değişti\. Hiçbir şey yapılmadı/); assert.equal(JSON.stringify(b.db.kartIlerleme), once); sec(b, alan(b.el('bolum_kart'), 'Kategori'), '');
    await de('kartlara baştan başla'); assert.match(await de('sıfırlama işlemini onayla'), /Bu destenin ilerlemesi başa alındı/); assert.deepEqual(Object.values(b.db.kartIlerleme).map((e) => [e.k, e.n]), [[1, 0], [1, 0]]); assert.match(await de('kart ilerlemesini sıfırla'), /Bu destede sıfırlanacak ilerleme yok/, 'başa alınmış kayıt yeniden sıfırlanmaz'); assert.ok(!b.el('bolum_kart').querySelectorAll('button').some((x) => x.textContent === 'İlerlemeyi Sıfırla'));
  }
  // Onay işaretli ve yıkıcı komut telefonun 🎤 düğmesinden kendiliğinden çalışmaz (pwa/mobil.js: yalnız güvenli komutlar)
  assert.match(src('pwa/mobil.js'), /requiresConfirmation/); assert.match(src('renderer/sesli_komut.js'), /onay: \(p, u\) => u\.kartSorusu\('sil'\)/); assert.match(src('renderer/sesli_komut.js'), /onay: \(p, u\) => u\.kartSorusu\('sifirla'\)/);
});

/* ================= 4b) Zayıf konular destesi ================= */
const P = require('../renderer/prova_olcum.js'); const KAL = require('../renderer/kalite.js'); const GUN = 86400000;
// KDV-1: 50, 60 → zayıf (55) · Kur Değerlemesi: 75, 80 → gelişiyor (78) · TFRS 16: 92, 95 → hazır · öbür konular denenmedi
const GECMIS = [{ id: 'kdv1', score: 50, ts: an - 3 * GUN }, { id: 'kdv1', score: 60, ts: an - 2 * GUN }, { id: 'kur', score: 75, ts: an - 2 * GUN }, { id: 'kur', score: 80, ts: an - GUN }, { id: 'tfrs16', score: 92, ts: an - GUN }, { id: 'tfrs16', score: 95, ts: an - GUN + 5 }];
test('Zayıf konular destesi: prova haritasında "zayıf" ve "gelişiyor" konuların soruları, en zayıf konu başta; arka yüz verilen referans işlevinden gelir; vaka, referanssız ve yinelenen soru kart olmaz', () => {
  const harita = P.harita({ gecmis: GECMIS, havuz: KAL.GOLD, izler: [], simdi: an }); assert.deepEqual(harita.filter((x) => x.adet).map((x) => [x.konu, x.durum, x.son]), [['KDV-1', 'zayif', 55], ['Kur Değerlemesi', 'gelisiyor', 78], ['TFRS 16 Kiralamalar', 'hazir', 94]]);
  const cagri = []; const ref = (g) => { cagri.push(g.id); return `[${g.konu}] referans metni`; }; const l = K.zayifKartlar(harita, KAL.GOLD, ref, P.DURUM_AD);
  assert.deepEqual(l.map((x) => [x.deste, x.konu, x.kaynak]), [['zayif', 'KDV-1', 'KDV-1 · zayıf · son provalar 55'], ['zayif', 'Kur Değerlemesi', 'Kur Değerlemesi · gelişiyor · son provalar 78']], 'hazır ve denenmemiş konular girmez; sıra haritanın sırası');
  assert.deepEqual(cagri, ['kdv1', 'kur'], 'referans yalnız desteye girecek sorular için istenir'); const kdv = KAL.GOLD.find((g) => g.id === 'kdv1'); assert.equal(l[0].on, kdv.q); assert.equal(l[0].arka, `Cevapta geçmesi beklenenler: ${Object.keys(kdv.must).join(' · ')}\n\n[KDV-1] referans metni`);
  assert.deepEqual(l.map((x) => x.anahtar), [`z:${K.ozet('kdv1')}`, `z:${K.ozet('kur')}`]); for (const x of l) { assert.match(x.anahtar, /^z:[0-9a-f]{8}$/); assert.doesNotThrow(() => K.ilerlemeKoy({}, x.anahtar, K.puanla(null, 'bildim', BUGUN, an))); } assert.deepEqual(K.zayifKartlar(harita, KAL.GOLD, ref, P.DURUM_AD), l, 'anahtar ve sıra kararlıdır');
  // Deste ve yüzler: öbür desteler gibi çalışır; depo.zayif yoksa deste boştur
  assert.deepEqual(K.deste('zayif', { zayif: l }), l); assert.deepEqual(K.deste('zayif', {}), []); assert.deepEqual(K.deste('zayif', { zayif: [{ deste: 'kendi', anahtar: 'k:x', on: 'a', arka: 'b' }, { deste: 'zayif', anahtar: 'bozuk', on: 'a', arka: 'b' }, { deste: 'zayif', anahtar: 'z:1', on: 'a', arka: '' }] }), [], 'başka desteden ya da bozuk kayıt girmez');
  assert.deepEqual(K.yuzler(l[0]), { on: kdv.q, arka: l[0].arka, kaynak: 'KDV-1 · zayıf · son provalar 55', oku: kdv.q, okunus: [] }); assert.equal(K.DESTE.zayif, 'Zayıf konular (prova)'); assert.deepEqual(K.ZAYIF_DURUM, ['zayif', 'gelisiyor']);
  // Alınmayanlar: gerçek fişten vaka, referansı boş ya da hata veren soru, kısa soru, kimliksiz soru; aynı kimlik bir kez
  const h2 = [{ konu: 'A', durum: 'zayif', son: 40 }, { konu: 'B', durum: 'gelisiyor', son: null }, { konu: 'C', durum: 'denenmedi', son: null }];
  const havuz = [{ id: 'b1', konu: 'B', q: 'B konusunda ilk soru nedir?' }, { id: 'a1', konu: 'A', q: 'A konusunda ilk soru nedir?' }, { id: 'a1', konu: 'A', q: 'Aynı kimlikle ikinci kayıt gelir mi?' }, { id: 'a2', konu: 'A', q: 'Gerçek fişten üretilen vaka sorusu', vaka: { referans: 'x' } }, { id: 'a3', konu: 'A', q: 'Referansı olmayan soru nedir?' },
    { id: 'a4', konu: 'A', q: 'Referansı hata veren soru nedir?' }, { id: 'a5', konu: 'A', q: 'kısa' }, { konu: 'A', q: 'Kimliği olmayan soru nedir?' }, { id: 'c1', konu: 'C', q: 'Denenmemiş konunun sorusu nedir?' }, { id: 'a6', konu: 'A', q: 'A konusunda\n ikinci   soru nedir?', must: { '': {}, ['x '.repeat(80)]: {} } }];
  const r2 = K.zayifKartlar(h2, havuz, (g) => { if (g.id === 'a3') return '  '; if (g.id === 'a4') throw new Error('yok'); return `ref ${g.id}`; }, {});
  assert.deepEqual(r2.map((x) => [x.konu, x.on, x.kaynak]), [['A', 'A konusunda ilk soru nedir?', 'A · zayif · son provalar 40'], ['A', 'A konusunda ikinci soru nedir?', 'A · zayif · son provalar 40'], ['B', 'B konusunda ilk soru nedir?', 'B · gelisiyor']], 'zayıf konu önce; puanı olmayan konuda "son provalar" yazılmaz');
  assert.match(r2[1].arka, /^Cevapta geçmesi beklenenler: (?:x ?){1,40}\n\nref a6$/, 'boş anahtar atılır, uzun anahtar kısalır'); assert.equal(r2[0].arka, 'ref a1');
  // Sınırlar: en çok 200 kart; arka yüz kısaltılır; harita ya da havuz yoksa boş
  const cok = K.zayifKartlar([{ konu: 'A', durum: 'zayif', son: 10 }], Array.from({ length: 250 }, (_, i) => ({ id: `q${i}`, konu: 'A', q: `Soru numarası ${i} nedir?` })), () => 'r'.repeat(5000)); assert.equal(cok.length, K.ZAYIF_EN_COK); assert.equal(cok[0].arka.length, 2400);
  assert.deepEqual(K.zayifKartlar(null, null, ref), []); assert.deepEqual(K.zayifKartlar(harita, [], ref), []); assert.deepEqual(K.zayifKartlar([], KAL.GOLD, ref), []);
  // Sıra: zayıf destede yeni kartlar destenin sırasıyla gelir (karıştırılmaz); vadesi gelen yine öndedir
  assert.deepEqual(K.sira(l, {}, BUGUN, { sirali: true }).map((x) => x.konu), ['KDV-1', 'Kur Değerlemesi']); assert.deepEqual(K.sira(cok, {}, BUGUN, { sirali: true }).map((x) => x.on).slice(0, 3), ['Soru numarası 0 nedir?', 'Soru numarası 1 nedir?', 'Soru numarası 2 nedir?']); assert.equal(K.sira(cok, {}, BUGUN, { sirali: true }).length, 10, 'günlük yeni kart payı bu destede de geçerli');
  assert.deepEqual(K.sira(l, { [l[1].anahtar]: { k: 1, son: BUGUN, n: 1, ts: 1 } }, BUGUN, { sirali: true }).map((x) => x.konu), ['Kur Değerlemesi', 'KDV-1']);
});
test('Zayıf konular ekranı: deste provalardan kendiliğinden kurulur; arka yüz Prova’daki referansla aynıdır ve depoya yazılmaz; konu hazır olunca soru desteden çıkar; prova yoksa ne yapılacağı söylenir (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, seed: { provaHistory: GECMIS.map((x) => ({ ...x, ts: Date.UTC(2026, 11, 27, 9) - (an - x.ts) })) } }); assert.ok(h.run("MODUL.ac('prova','kart')")); const k = h.el('bolum_kart'); const d = () => h.el('kartDesteSec');
    assert.deepEqual(d().querySelectorAll('option').map((o) => o.value), ['terim', 'kendi', 'zayif']); assert.equal(d().querySelectorAll('option')[2].textContent, 'Zayıf konular (prova) (2)'); assert.equal(d().value, 'terim', 'varsayılan deste değişmez');
    sec(h, d(), 'zayif'); assert.equal(h.db.kartAyar.deste, 'zayif'); assert.match(k.textContent, /Bu deste Prova’daki zayıf nokta haritasından kendiliğinden kurulur/); assert.match(k.textContent, /Bugün sorulacak2/); assert.match(k.textContent, /Yeni2/);
    const soru = (id) => h.run(`provaPool().find((g) => g.id === ${JSON.stringify(id)}).q`); const ref = (id) => h.run(`provaReference(provaPool().find((g) => g.id === ${JSON.stringify(id)}))`);
    assert.equal(k.querySelector('.kt-on').textContent, soru('kdv1'), 'en zayıf konu başta'); assert.match(k.querySelector('.kt-ust').textContent, /^KDV-1 · zayıf · son provalar 55Yeni$/); assert.equal(k.querySelector('.kt-arka'), null); assert.ok(!k.querySelectorAll('label').some((l) => l.textContent.startsWith('Cevabını yaz')), 'yazılı cevap kutusu yalnız terimlerde');
    h.dugme(k, 'Arka Yüzü Göster').click(); const arka = k.querySelector('.kt-arka'); assert.equal(arka.className, 'kt-arka uzun'); assert.ok(ref('kdv1').length > 100); assert.equal(arka.textContent, `Cevapta geçmesi beklenenler: 191 · 391 · 28'i · 190/devreden · 360/ödenecek\n\n${ref('kdv1')}`.slice(0, 2400), 'arka yüz = beklenenler + Prova referansı');
    h.dugme(k, 'Bilemedim').click(); const anahtar = `z:${K.ozet('kdv1')}`; assert.deepEqual([h.db.kartIlerleme[anahtar].k, h.db.kartIlerleme[anahtar].n], [1, 1]); assert.equal(k.querySelector('.kt-on').textContent, soru('kur')); assert.match(k.querySelector('.kt-ust').textContent, /^Kur Değerlemesi · gelişiyor · son provalar 78/);
    assert.ok(!/ZORUNLU|TDHP|VUK md/.test(JSON.stringify(h.db)), 'referans metni depoya yazılmaz; yalnız ilerleme'); assert.equal(h.giden('llm-start').length, 0, 'model çağrısı yok');
    // Konu provada düzelince (son üç ortalama 85+) sorusu desteden çıkar; ilerleme kaydı yerinde kalır
    h.run(`store.set('provaHistory', [...provaHistory(), { id: 'kdv1', score: 98, ts: Date.now() - 2000 }, { id: 'kdv1', score: 99, ts: Date.now() - 1000 }, { id: 'kdv1', score: 100, ts: Date.now() }])`); h.run("MODUL.ac('prova','kart')");
    assert.equal(d().querySelectorAll('option')[2].textContent, 'Zayıf konular (prova) (1)'); assert.equal(k.querySelector('.kt-on').textContent, soru('kur')); assert.ok(!k.textContent.includes(soru('kdv1'))); assert.ok(h.db.kartIlerleme[anahtar]);
    // Sıfırlama bu destede de çalışır; prova kaydı yoksa deste boştur ve ne yapılacağı söylenir
    h.dugme(k, 'Arka Yüzü Göster').click(); h.dugme(k, 'Bildim').click(); assert.match(k.textContent, /Bugünlük bu destede sorulacak kart kalmadı/); assert.equal(h.run('KART_ISLEM.durum().islenen'), 1);
    const b = sayfaAc({ mobil }); b.run("MODUL.ac('prova','kart')"); assert.equal(b.el('kartDesteSec').querySelectorAll('option')[2].textContent, 'Zayıf konular (prova) (0)'); sec(b, b.el('kartDesteSec'), 'zayif');
    assert.equal(b.el('bolum_kart').querySelector('.bos').textContent, 'Prova’da zayıf ya da gelişmekte olan konu yok. Prova’da soru çözdükçe, son provalarının ortalaması 85 puanın altında kalan konuların soruları burada kart olur.'); assert.equal(P.HAZIR, 85, 'eşik prova ölçümünün kendi sabitidir');
  }
});
test('Sesle deste: "zayıf konu kartlarını aç", "kendi kartlarımı aç", "terim destesini aç" sekmeyi açar ve desteyi seçer (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, seed: { provaHistory: GECMIS.map((x) => ({ ...x, ts: Date.UTC(2026, 11, 27, 9) - (an - x.ts) })) } }); const soyle = async (m) => { h.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(h, 2000); };
    assert.match(await soyle('zayıf konu kartlarını aç'), /Zayıf konular \(prova\): bugün 2 kart\./); assert.ok(h.acik('provaPanel')); assert.equal(h.el('provaPanel').dataset.alt, 'kart'); assert.equal(h.db.kartAyar.deste, 'zayif'); assert.equal(h.el('kartDesteSec').value, 'zayif'); assert.match(h.el('bolum_kart').querySelector('.kt-ust').textContent, /^KDV-1 · zayıf/);
    assert.match(await soyle('arka yüzü göster'), /Arka yüz açıldı/); assert.match(h.el('bolum_kart').querySelector('.kt-arka').textContent, /^Cevapta geçmesi beklenenler: 191 · 391/); assert.match(await soyle('bildim'), /Bildim: sıradaki kart/); assert.ok(h.db.kartIlerleme[`z:${K.ozet('kdv1')}`]);
    assert.match(await soyle('kendi kartlarımı aç'), /Kendi kartlarım: bugün 0 kart\./); assert.equal(h.db.kartAyar.deste, 'kendi'); assert.match(await soyle('terim destesini aç'), /Terimler \(TR ↔ EN\): bugün 10 kart\./); assert.equal(h.el('kartDesteSec').value, 'terim');
    assert.equal(h.run("KART_ISLEM.deste('soru')"), false); assert.equal(h.db.kartAyar.deste, 'terim');
  }
  for (const [soz, deste] of [['Zayıf konu kartlarını aç', 'zayif'], ['zayıf kartları göster', 'zayif'], ['Kendi kartlarımı aç', 'kendi'], ['Terim destesini aç', 'terim'], ['open weak cards', 'zayif']]) { const r = KOMUT.coz(soz); assert.deepEqual([r.adimlar[0].id, r.adimlar[0].p], ['kart.deste', { deste }], soz); }
  for (const [soz, id] of [['terim kartlarını aç', 'modul'], ['kendi kartımı sil', 'kart.sil'], ['kendi kartımı düzenle', 'kart.form'], ['sonraki soru', 'prova.sonraki']]) assert.equal(KOMUT.coz(soz).adimlar[0].id, id, `${soz}: eski komut değişmedi`);
  const kayit = KOMUT.KAYIT.find((x) => x.id === 'kart.deste'); assert.deepEqual([kayit.risk, kayit.requiresConfirmation, kayit.platform], ['guvenli', false, ['electron', 'pwa']]);
});

/* ================= 5) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; sayfada bir kez; canlı hat kartları bilmez; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/kart.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey|bridge\.invoke/, 'kartlar yereldir');
  assert.doesNotMatch(k, /Math\.random/, 'sıra rastgele değildir: aynı gün aynı sıra'); assert.doesNotMatch(src('renderer/app.js'), /KART\b|kartIlerleme|kart\.js/, 'canlı cevap hattı kartları kullanmaz');
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/kart.js"').length, 2); assert.ok(sira('konusma') < sira('kart') && sira('vergi_takvimi') < sira('kart') && sira('kart') < sira('sesli_niyet'));
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/kart\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); assert.ok(derle.scriptList(s).includes('renderer/kart.js')); assert.match(src('pwa/mobil.js').slice(src('pwa/mobil.js').indexOf('const MODUL_SOZ')), /\['kart', \//);
});
