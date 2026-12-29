'use strict';
// Komut Paleti (renderer/palet.js): sesli komut defterinin klavye ve dokunma yüzü. Arama, çalıştırma yolu (tek motor), onay kuralları,
// telefondaki komut arama düğmesi ve mikrofon düğmesinin yerel defter yolu. Ağ, mikrofon ve gerçek pencere yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const P = require('../renderer/palet.js'); const S = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..');
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const satirlar = (h) => h.el('paletListe').querySelectorAll('.pl-satir'); const sozler = (h) => satirlar(h).map((r) => r.querySelector('b').textContent);
const yaz = (h, m) => { const g = h.el('paletGirdi'); g.value = m; g.ates('input'); return g; }; const tus = (h, key, ek = {}) => h.el('paletGirdi').ates('keydown', { key, bubbles: true, ...ek });
const acik = (h) => !h.el('paletKutu').hidden;

/* ================= 1) Dizin ve arama (saf) ================= */
const MASA = P.dizin(S, 'masaustu'); const PWA = P.dizin(S, 'pwa');
test('Dizin defterin kendisidir: her örnek söz bir satır, her satır kendi komutuna çözülür; telefonda yalnız telefonda çalışanlar', () => {
  assert.equal(MASA.length, S.KAYIT.filter((k) => k.ortam.includes('masaustu')).reduce((t, k) => t + k.ornek.length, 0)); assert.ok(MASA.length > 250, String(MASA.length));
  for (const x of MASA) { const r = S.coz(x.soz); assert.equal(r && r.adimlar && r.adimlar[0].id, x.id, `${x.soz} → ${JSON.stringify(r)}`); assert.ok(x.ara.length && x.ad && x.grup, x.soz); }
  const idler = (l) => new Set(l.map((x) => x.id)); assert.deepEqual([...idler(PWA)].sort(), S.KAYIT.filter((k) => k.ortam.includes('pwa')).map((k) => k.id).sort()); for (const id of ['kamera', 'gizli', 'ekran.tara', 'uygulama.kapat', 'windows']) assert.ok(idler(MASA).has(id) && !idler(PWA).has(id), id);
  assert.equal(MASA.filter((x) => x.ilk).length, idler(MASA).size, 'her komutun tam bir ilk örneği var'); assert.ok(MASA.filter((x) => !x.ilk).every((x) => x.ek.length === 0), 'ad ve eş söyleyiş yalnız ilk örnekte aranır');
});
test('Serbest metin isteyen komut "doldur", silen ve kapatan komut "onay ister" olarak işaretlenir', () => {
  const bul = (id) => MASA.filter((x) => x.id === id); for (const id of ['sirket.sil', 'sirket.sec', 'sirket.kaydet', 'not.al', 'windows', 'sorgu']) assert.ok(bul(id).length && bul(id).every((x) => x.doldur), id);
  for (const id of ['dinle.ac', 'modul', 'palet', 'hiz.sec', 'kart.puan', 'indir', 'hesap']) assert.ok(bul(id).every((x) => !x.doldur), id);
  for (const id of ['sohbet.temizle', 'sirket.sil', 'cevap.sil', 'uygulama.kapat', 'gizli']) assert.ok(bul(id).every((x) => x.onay), id); assert.ok(bul('modul').every((x) => !x.onay) && bul('palet').every((x) => !x.onay));
  assert.equal(bul('palet')[0].kisayol, 'Ctrl+K');
});
test('Arama: Türkçe harf ve ek gözetmez, sorgunun her sözcüğü geçmeli; örnek sözdeki eşleşme öndedir; eş söyleyiş de bulur', () => {
  const ara = (q, son) => P.ara(MASA, q, S.katla, son).map((x) => x.soz);
  assert.equal(ara('nakit akisi')[0], 'Nakit akışını göster'); assert.equal(ara('NAKİT AKIŞI')[0], 'Nakit akışını göster'); assert.equal(ara('ajanda')[0], 'Ajandayı aç'); assert.equal(ara('yaslandirma')[0], 'Yaşlandırma raporunu aç');
  assert.equal(ara('mizan fark')[0], 'Mizan farkını aç'); assert.equal(ara('takvim dosya')[0], 'Takvim dosyasını indir'); assert.equal(ara('terim kart')[0], 'Terim kartlarını aç'); assert.equal(ara('komut palet')[0], 'Komut paletini aç');
  assert.ok(ara('ses gitti').length >= 1 && MASA.find((x) => x.soz === ara('ses gitti')[0]).id === 'ses.yenile', 'eş söyleyişle bulunur'); assert.ok(ara('ekran paylasim').some((s) => /Gizli mod/i.test(s)), 'komutun adıyla bulunur');
  assert.deepEqual(ara('zzzyok'), []); assert.deepEqual(ara('nakit zzzyok'), [], 'sözcüklerden biri hiç geçmiyorsa satır gelmez'); assert.ok(ara('a').length <= P.SATIR && ara('').length === P.SATIR);
  assert.equal(new Set(ara('ac')).size, ara('ac').length, 'aynı söz iki kez listelenmez'); assert.ok(ara('x'.repeat(500)).length === 0);
  // Çok örnekli komut (alt sekmeler) listeyi doldurmaz: kendi örneği sorguyu karşılıyorsa, aynı komutun yalnız uzun adı sayesinde eşleşen öbür örneği gelmez
  const modul = (q) => P.ara(MASA, q, S.katla, []).filter((x) => x.id === 'modul').map((x) => x.soz); assert.deepEqual(modul('nakit'), ['Nakit akışını göster']); assert.deepEqual(modul('ajanda'), ['Ajandayı aç']); assert.deepEqual(modul('yaşlandırma'), ['Yaşlandırma raporunu aç']); assert.deepEqual(ara('takvim dos'), ['Takvim dosyasını indir']);
  // Alt sekmenin kendi işleri de (kopyala, aktar, kapat) aynı aramada, sekmeyi açan komutun arkasından gelir
  assert.deepEqual(ara('nakit'), ['Nakit akışını göster', 'Nakit planına aktar']); assert.deepEqual(ara('ajanda'), ['Ajandayı aç', 'Ajandayı kopyala']); assert.deepEqual(ara('yaşlandırma'), ['Yaşlandırma raporunu aç', 'Yaşlandırma özetini kopyala', 'Dosyayı kapat', 'Nakit planına aktar']); assert.deepEqual(ara('mizan fark').slice(0, 2), ['Mizan farkını aç', 'Mizan farkı özetini kopyala']);
  // Komutun hiçbir örneği karşılamıyorsa ad ve eş söyleyiş yine bulur (yukarıdaki "ses gitti" ve "ekran paylasim")
  const p = (q) => P.ara(MASA, q, S.katla, []); assert.ok(p('ses gitti').every((x) => x.id !== 'modul')); assert.ok(p('opak').every((x) => /opak/i.test(S.katla(x.soz))), 'örnekte geçen sözcük için ad araması devreye girmez');
});
test('Son kullanılanlar: boş aramada başta, aramada öne çıkar; en çok 8 söz, tekrar ve bozuk kayıt tutulmaz', () => {
  let son = []; for (let i = 0; i < 12; i++) son = P.sonEkle(son, `söz ${i}`); assert.equal(son.length, P.SON_EN_COK); assert.equal(son[0], 'söz 11'); son = P.sonEkle(son, 'söz 5'); assert.deepEqual([son[0], son.filter((x) => x === 'söz 5').length], ['söz 5', 1]);
  assert.deepEqual(P.sonEkle(['a'], '   '), ['a']); assert.deepEqual(P.sonTemiz([1, null, 'a', 'a', '', 'x'.repeat(200), 'b']), ['a', 'b']); assert.deepEqual(P.sonTemiz('bozuk'), []); assert.equal(P.sonEkle([], `  çok   boşluklu   söz  `)[0], 'çok boşluklu söz');
  const bos = P.ara(MASA, '', S.katla, ['Mizan farkını aç', 'defterde olmayan söz']); assert.deepEqual([bos[0].soz, bos[0].son, bos[1].son], ['Mizan farkını aç', true, undefined]); assert.equal(bos.length, P.SATIR);
  const a = P.ara(MASA, 'ac', S.katla, ['Mizan farkını aç']); assert.equal(a[0].soz, 'Mizan farkını aç', 'eşit eşleşmede son kullanılan öndedir'); assert.ok(!P.ara(MASA, 'zzz', S.katla, ['Mizan farkını aç']).length, 'eşleşmeyen son kullanılan listeye girmez');
});

/* ================= 2) Ekran: bilgisayar ve telefon ================= */
test('Palet düğmeyle açılır, arar ve seçilen sözü komut motoruna verir; son kullanılan cihazda saklanır; Esc ve dışarı basış kapatır', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); const b = h.el('paletBtn'); assert.equal(acik(h), false); assert.equal(b.parentNode.className, 'ust-araclar', 'telefonda da üst başlıkta: panel açıkken ☰ menüsü gizlidir, başlık her zaman görünür'); if (mobil) assert.equal(b.getAttribute('aria-label'), 'Komut ara');
    b.click(); assert.ok(acik(h)); assert.equal(b.getAttribute('aria-expanded'), 'true'); assert.ok(h.belge.classList.contains('palet-acik')); assert.equal(satirlar(h).length, P.SATIR); assert.equal(h.sayfa.document.activeElement, h.el('paletGirdi'));
    yaz(h, 'nakit akisi'); assert.equal(sozler(h)[0], 'Nakit akışını göster'); assert.equal(satirlar(h)[0].getAttribute('aria-selected'), 'true'); assert.equal(h.el('paletGirdi').getAttribute('aria-activedescendant'), 'paletSatir0');
    tus(h, 'Enter'); assert.equal(acik(h), false, 'çalıştırınca kapanır'); assert.match(await bekle(h), /Nakit Akışı açıldı/); assert.ok(h.acik('studyoPanel')); assert.equal(h.el('studyoPanel').dataset.alt, 'nakit'); assert.deepEqual(h.db.paletSon, ['Nakit akışını göster']);
    // Ok tuşlarıyla seçim, fareyle / dokunarak çalıştırma
    b.click(); assert.equal(sozler(h)[0], 'Nakit akışını göster', 'son kullanılan başta'); assert.match(satirlar(h)[0].textContent, /son kullanılan/); yaz(h, 'takvim'); const once = sozler(h); tus(h, 'ArrowDown'); assert.equal(satirlar(h)[1].getAttribute('aria-selected'), 'true'); tus(h, 'ArrowUp'); tus(h, 'ArrowUp'); assert.equal(satirlar(h).at(-1).getAttribute('aria-selected'), 'true', 'baştan yukarı sona sarar');
    satirlar(h)[once.indexOf('Vergi takvimini göster')].click(); assert.match(await bekle(h), /Vergi Takvimi açıldı/); assert.ok(h.acik('mevzuatPanel')); assert.deepEqual(h.db.paletSon.slice(0, 2), ['Vergi takvimini göster', 'Nakit akışını göster']);
    b.click(); tus(h, 'Escape'); assert.equal(acik(h), false); assert.ok(h.acik('mevzuatPanel'), 'Esc yalnız paleti kapatır, alttaki panel açık kalır'); b.click(); b.click(); assert.equal(acik(h), false, 'düğmeye ikinci basış kapatır');
    b.click(); (h.sayfa.belgeOlay.pointerdown || []).forEach((f) => f({ target: h.el('answerBox') })); assert.equal(acik(h), false, 'dışarı basış kapatır'); b.click(); (h.sayfa.belgeOlay.pointerdown || []).forEach((f) => f({ target: h.el('paletGirdi') })); assert.ok(acik(h), 'kutunun içine basış kapatmaz'); h.run('PALET_KAPAT()');
  }
});
test('Yazılan cümle de komuttur: zincir çalışır, hızlı hesap sonucu gelir; anlaşılmayan söz hiçbir şeyi değiştirmez', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); h.el('paletBtn').click(); yaz(h, 'hızı yavaşa al ve yazıyı büyüt'); assert.match(satirlar(h)[0].textContent, /Yazdığını komut olarak çalıştır/); assert.ok(satirlar(h)[0].classList.contains('pl-serbest')); tus(h, 'Enter');
    await bekle(h); assert.equal(h.el('paceSelect').value, 'slow'); assert.equal(h.el('fontSizeSelect').value, '14px'); assert.equal(h.db.paletSon[0], 'hızı yavaşa al ve yazıyı büyüt');
    h.el('paletBtn').click(); yaz(h, '72 bin brütün neti'); assert.match(satirlar(h)[0].textContent, /^“72 bin brütün neti”/); tus(h, 'Enter'); assert.match(await bekle(h), /neti .* TL/); assert.ok(h.acik('studyoPanel'));
    // Defterde olmayan söz: liste boş, tek satır "yazdığını çalıştır"; motor "tanımadım" der, hiçbir panel ya da ayar değişmez
    const hiz = h.el('paceSelect').value; h.run('closePanels()'); h.el('paletBtn').click(); yaz(h, 'bulutları mora boya'); assert.deepEqual(sozler(h), ['“bulutları mora boya”']); tus(h, 'Enter'); assert.match(await bekle(h), /tanımadım/); assert.equal(h.el('paceSelect').value, hiz); assert.ok(!h.acik('studyoPanel'));
    h.el('paletBtn').click(); yaz(h, '   '); assert.equal(satirlar(h).length, P.SATIR, 'boş sorgu varsayılan listeyi gösterir'); h.run('PALET_KAPAT()');
  }
});
test('Serbest metinli komut çalıştırılmaz, kutuya yazılır; Tab da doldurur; silen komut paletten de onaysız çalışmaz', async () => {
  const h = sayfaAc({ seed: { jdProfiles: { 'Kaya Tekstil': 'ilan' }, lastCompany: '' } }); h.run("showCard('Askerlik durumunuz nedir?', 'Askerlikten muafım.', 'instant', 'ANLIK', 'full')"); const kart = () => h.el('answerBox').querySelectorAll('.qa-card').length;
  h.el('paletBtn').click(); yaz(h, 'şirket sil'); assert.equal(sozler(h)[0], 'Kaya Tekstil şirketini sil'); assert.match(satirlar(h)[0].textContent, /onay ister/); tus(h, 'Enter'); assert.ok(acik(h), 'palet açık kalır'); assert.equal(h.el('paletGirdi').value, 'Kaya Tekstil şirketini sil'); assert.ok(h.db.jdProfiles['Kaya Tekstil'], 'hiçbir şey silinmedi'); assert.equal(h.db.paletSon, undefined);
  // Kutudaki söz artık örneğin kendisi: satır "Enter: çalıştırır" der, ikinci Enter komutu motora verir; motor yine onay ister
  assert.match(satirlar(h)[0].textContent, /Enter: çalıştırır/); tus(h, 'Enter'); assert.equal(acik(h), false); await bekle(h, 400); assert.match(h.el('sesliKart').textContent, /Kaya Tekstil profili/); assert.ok(h.db.jdProfiles['Kaya Tekstil'], 'onay verilmeden silinmez'); h.el('sesliKart').querySelectorAll('button').find((x) => x.textContent === 'Vazgeç').click(); assert.ok(h.db.jdProfiles['Kaya Tekstil']); h.el('paletBtn').click();
  yaz(h, 'not al'); tus(h, 'Tab'); assert.match(h.el('paletGirdi').value, /^Not al/i); assert.ok(acik(h)); yaz(h, 'Not al yarın bankayı ara'); tus(h, 'Enter'); await bekle(h); assert.match(h.run('cheatNotes.value'), /yarın bankayı ara/);
  // Yıkıcı komut: motorun onayı paletten de istenir
  h.el('paletBtn').click(); yaz(h, 'sohbeti temizle'); tus(h, 'Enter'); await bekle(h, 400); assert.equal(kart(), 1, 'onaysız silinmez'); assert.match(h.el('sesliKart').textContent, /onayla/i); h.el('paletBtn').click(); yaz(h, 'onayla'); tus(h, 'Enter'); await bekle(h); assert.equal(kart(), 0, 'onaydan sonra silinir');
});
test('Sesle de açılır ve kapanır; yalın "kapat" önce paleti kapatır, alttaki panel açık kalır; Göz Teması şeridinde önce normal görünüme dönülür', async () => {
  const soyle = async (h, m) => { h.yay('sesli-komut', m); return bekle(h, 3000); };
  const h = sayfaAc(); h.el('studyoBtn').click(); assert.match(await soyle(h, 'komut paletini aç'), /Komut paleti açıldı/); assert.ok(acik(h) && h.acik('studyoPanel')); assert.match(await soyle(h, 'komut paletini aç'), /zaten açık/);
  assert.match(await soyle(h, 'kapat'), /Komut paleti kapandı/); assert.ok(!acik(h) && h.acik('studyoPanel'), 'panel açık kaldı'); assert.match(await soyle(h, 'kapat'), /Stüdyo kapandı/); assert.match(await soyle(h, 'komut aramayı aç'), /açıldı/); assert.match(await soyle(h, 'komut paletini kapat'), /kapandı/); assert.equal(acik(h), false);
  await soyle(h, 'göz temasını aç'); assert.ok(h.belge.classList.contains('goz')); assert.match(await soyle(h, 'komut paletini aç'), /Komut paleti açıldı/); assert.ok(!h.belge.classList.contains('goz'), 'şeritten çıkıldı'); assert.ok(acik(h));
  const k = S.KAYIT.find((x) => x.id === 'palet'); assert.deepEqual([k.grup, k.kontrol, k.risk, k.ortam], ['gorunum', ['paletBtn'], 'guvenli', ['masaustu', 'pwa']]);
});
test('Ctrl+K (⌘K): odak nerede olursa olsun açar ve kapatır; Shift ya da Alt ile başka kısayoldur; Göz Teması şeridinde sözle aynı yoldan gider; Esc odak dışarıdayken de kapatır', async () => {
  const h = sayfaAc(); const bas = (ek) => { const o = { key: 'k', ctrlKey: true, bubbles: true, ...ek }; h.el('answerBox').ates('keydown', o); return o; };
  bas(); assert.ok(acik(h)); assert.equal(h.sayfa.document.activeElement, h.el('paletGirdi')); bas(); assert.equal(acik(h), false, 'ikinci basış kapatır'); bas({ key: 'K' }); assert.ok(acik(h), 'Caps Lock açıkken de'); bas({ ctrlKey: false, metaKey: true }); assert.equal(acik(h), false, 'Mac klavyesinde ⌘K');
  for (const ek of [{ shiftKey: true }, { altKey: true }, { ctrlKey: false }, { key: 'j' }]) { bas(ek); assert.equal(acik(h), false, JSON.stringify(ek)); }
  // Odak kutunun dışındayken de Esc paleti kapatır (alttaki panelin açık kaldığı gerçek pencerede sınanır: e2e/app.spec.js, yakalama aşaması)
  bas(); assert.ok(acik(h)); h.el('answerBox').ates('keydown', { key: 'Escape', bubbles: true }); assert.equal(acik(h), false); assert.match(src('renderer/palet.js'), /if \(e\.key !== 'Escape' \|\| !acikMi\(\)\) return; e\.preventDefault\(\); if \(e\.stopImmediatePropagation\) e\.stopImmediatePropagation\(\); kapat\(\); \}, true\);/);
  // Şeritte kutu sığmaz: komut motoru önce şeritten çıkar, sonra paleti açar (sesli komutla aynı yol)
  h.yay('sesli-komut', 'göz temasını aç'); await bekle(h, 3000); assert.ok(h.belge.classList.contains('goz')); bas(); assert.equal(acik(h), false, 'şeritte doğrudan açılmaz'); assert.match(await bekle(h, 3000), /Komut paleti açıldı/); assert.ok(acik(h) && !h.belge.classList.contains('goz'), 'şeritten çıkıldı, palet açıldı');
});
test('Canlı hatta dokunmaz: palet komutu transkripte, görüşme geçmişine ve modele girmez; soket ve istek açılmaz', async () => {
  const h = sayfaAc(); const gecmis = h.run('sessionHistory.length'); const metin = h.el('transcriptBox').textContent; const soket = h.sockets.length;
  h.el('paletBtn').click(); yaz(h, 'mevzuatı aç'); tus(h, 'Enter'); await bekle(h); assert.ok(h.acik('mevzuatPanel')); h.el('paletBtn').click(); yaz(h, 'KDV iadesi nasıl yapılır'); tus(h, 'Enter'); await bekle(h);
  assert.equal(h.run('sessionHistory.length'), gecmis); assert.equal(h.el('transcriptBox').textContent, metin); assert.equal(h.giden('llm-start').length, 0, 'soru cümlesi paletten modele gitmez'); assert.equal(h.sockets.length, soket); assert.equal(h.el('answerBox').querySelectorAll('.qa-card').length, 0);
});
test('Telefonda mikrofon düğmesi: defterdeki komut cihazda çalışır, model isteği gitmez; eski hızlı sözler ve soru yolu değişmez', async () => {
  const h = sayfaAc(); delete h.ctx.electronAPI; h.bridge.mobil = true; let dinleyici; h.ctx.SpeechRecognition = class { constructor() { dinleyici = this; } start() {} abort() {} }; h.run(src('pwa/mobil.js'));
  const soyle = async (s) => { h.el('pwaVoiceCmdBtn').click(); const d = dinleyici; await d.onresult({ results: [[{ transcript: s }]] }); d.onend(); return bekle(h, 800); };
  assert.match(await soyle('hızı yavaşa al'), /Yavaş/); assert.equal(h.el('paceSelect').value, 'slow'); assert.match(await soyle('ajandayı aç'), /açıldı/); assert.ok(h.acik('mevzuatPanel')); assert.equal(h.el('mevzuatPanel').dataset.alt, 'ajanda');
  assert.match(await soyle('yaşlandırma raporunu aç'), /açıldı/); assert.equal(h.el('studyoPanel').dataset.alt, 'yaslandirma'); await soyle('komut paletini aç'); assert.ok(acik(h)); h.run('PALET_KAPAT()');
  assert.equal(h.giden('llm-start').length, 0, 'yerel komut modele gitmez'); assert.match(await soyle('masraf'), /Masraf açıldı/, 'eski hızlı söz aynen çalışır');
  // Komut olmayan soru: defter eşleşmez; anahtar yokken soru olarak gönderilir (eski davranış)
  const once = h.giden('llm-start').length; await soyle('KDV iadesi nasıl yapılır'); assert.equal(h.el('paceSelect').value, 'slow'); assert.ok(h.giden('llm-start').length >= once);
  const m = src('pwa/mobil.js'); assert.ok(m.indexOf('const fast = runLocalFastCommand(said)') < m.indexOf('root.SESLI_KOMUT.coz(said)') && m.indexOf('root.SESLI_KOMUT.coz(said)') < m.indexOf('await askGeminiVoiceRouter(said)'), 'sıra: hızlı söz → defter → model'); assert.doesNotMatch(m.slice(m.indexOf('const KY = ')).split('\n').slice(0, 5).join('\n'), /anla\(|puanla\(/, 'benzerlikle eşleşme yok: yalnız kesin kalıp');
  // Silen, kapatan ve onay isteyen komut ile "onayla" sözü mikrofon düğmesinden cihazda çalışmaz: çevredeki ses bir şey silemez, onay veremez
  const guvenli = (soz) => S.coz(soz).adimlar.every((x) => { const k = S.KAYIT.find((y) => y.id === x.id); return x.id !== 'onayla' && !k.requiresConfirmation && k.riskOf(x.p) !== 'yikici'; });
  for (const soz of ['hızı yavaşa al', 'ajandayı aç', 'komut paletini aç', 'arka yüzü göster', 'bildim', 'vazgeç']) assert.equal(guvenli(soz), true, soz); for (const soz of ['sohbeti temizle', 'Kaya Tekstil şirketini sil', 'son kartı sil', 'vakayı sil', 'onayla', 'hızı yavaşa al ve sohbeti temizle']) assert.equal(guvenli(soz), false, soz);
  // Yazıyla istenen silme onay bekliyor: mikrofondan duyulan "onayla" onay sayılmaz, hiçbir şey silinmez
  h.run("showCard('Soru bir', 'Cevap bir', 'tech', 'TEKNİK', 'full')"); const kartSay = () => h.el('answerBox').querySelectorAll('.qa-card').length; const oncekiKart = kartSay(); assert.ok(oncekiKart >= 1);
  h.run("window.sesliKomutYaz('sohbeti temizle')"); await bekle(h, 400); assert.match(h.el('sesliKart').textContent, /onayla/i, 'onay bekleniyor'); await soyle('onayla'); assert.equal(kartSay(), oncekiKart, 'mikrofondan gelen "onayla" silmez'); h.run("window.sesliKomutYaz('vazgeç')"); await bekle(h, 400); assert.equal(kartSay(), oncekiKart);
  assert.match(m, /const guvenli = \(x\) => \{ const k = KY\.find\(\(y\) => y\.id === x\.id\); return !!k && x\.id !== 'onayla' && !k\.requiresConfirmation && k\.riskOf\(x\.p\) !== 'yikici'; \};/); assert.match(m, /if \(adimlar && adimlar\.every\(guvenli\)\) \{/);
});
test('Telefonda mikrofon düğmesi: alt sekmenin kendi işi eski hızlı sözden önce defterde aranır ("dosyayı kapat" ana ekrana dönmez); kart silme mikrofondan başlamaz, "sil" sözü sohbeti silmeye çevrilmez', async () => {
  const h = sayfaAc({ seed: { kartlar: [{ id: 'c1', on: 'Reeskont nedir?', arka: 'İndirgeme', ts: 1 }], kartAyar: { deste: 'kendi', yon: 'tr-en', kategori: '' } } }); delete h.ctx.electronAPI; h.bridge.mobil = true; let dinleyici; h.ctx.SpeechRecognition = class { constructor() { dinleyici = this; } start() {} abort() {} };
  const okunan = []; h.ctx.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } }; h.ctx.speechSynthesis = { cancel() {}, getVoices: () => [], speak: (u) => okunan.push(u.text) }; h.run(src('pwa/mobil.js'));
  const soyle = async (s) => { h.el('pwaVoiceCmdBtn').click(); const d = dinleyici; d.onresult({ results: [[{ transcript: s }]] }); d.onend(); return bekle(h, 1600); }; const pano = () => h.giden('clipboard-write').length;
  // Yüklü dosya: kopyala, aktar ve kapat sözleri sekmede kalır ve işi yapar
  assert.match(await soyle('yaşlandırma raporunu aç'), /Bölüm açıldı/, 'sekme açma sözü eski yoldan çalışmaya devam eder'); const i = h.el('yaslandirmaDosya'); i.files = [{ name: 'cari.csv', size: 10, arrayBuffer: async () => new Uint8Array(Buffer.from('Cari;Tarih;Vade Tarihi;Borç;Alacak\nKaya;01.12.2026;20.01.2027;100;0\n')).buffer }]; i.ates('change'); assert.match(await bekle(h, 400), /cari\.csv: 1 satır okundu/);
  assert.match(await soyle('yaşlandırma özetini kopyala'), /Yaşlandırma özeti panoya kopyalandı/); assert.equal(pano(), 1); assert.match(await soyle('nakit planına aktar'), /Nakit Akışı planına yazıldı/); assert.equal(h.db.nakitPlan.genel.kalemler.length, 1); assert.equal(h.el('studyoPanel').dataset.alt, 'yaslandirma', '"nakit planı" sözü Nakit sekmesini açmaz');
  assert.match(await soyle('dosyayı kapat'), /Yüklü dosya kapatıldı/); assert.ok(h.acik('studyoPanel'), '"kapat" sözü ana ekrana döndürmez'); assert.match(h.el('bolum_yaslandirma').textContent, /Henüz dosya yok/);
  assert.match(await soyle('ajandayı kopyala'), /Ajanda panoya kopyalandı/); assert.equal(pano(), 2); assert.match(await soyle('mizan yükle'), /Dosya seçici/); assert.ok(h.acik('beyanPanel'));
  // Kendi kartı: form ve kayıt defterden; silme ve sıfırlama mikrofondan başlamaz, sohbet silme düğmesi de kurulmaz
  assert.match(await soyle('kart ekle'), /Kart formu açıldı/); assert.equal(h.el('provaPanel').dataset.alt, 'kart'); assert.match(await soyle('kartı kaydet'), /Kartın ön yüzünü yaz/, '"kaydet" sözü ayarları kaydetmeye çevrilmez');
  for (const soz of ['kendi kartımı sil', 'kart ilerlemesini sıfırla']) { assert.match(await soyle(soz), /Bu komut onay ister; mikrofon düğmesinden çalışmaz/, soz); assert.notEqual(h.el('resetBtn').dataset.armed, '1', soz); assert.notEqual(h.el('sesliKart').style.display, 'flex', soz); } assert.equal(h.db.kartlar.length, 1); assert.match(okunan.at(-1), /Bu komut onay ister/);
  // Mali tablolarda sınıflandırma, hatırlatma metni ve deste seçimi: içlerindeki "kapat" ve "mizan" sözleri eski yola düşmez
  assert.match(await soyle('ters bakiyeleri aktar'), /Ters bakiyeli alt hesaplar: Karşı hesaba aktar/); assert.equal(h.el('beyanPanel').dataset.alt, 'malitablo'); assert.match(await soyle('yeniden sınıflandırmayı kapat'), /Olduğu gibi göster/); assert.ok(h.acik('beyanPanel'), '"kapat" sözü ana ekrana döndürmez'); assert.deepEqual({ ...h.db.maliTabloAyar }, { sinifla: false });
  assert.match(await soyle('önceki dönemi kaldır'), /Kaldırılacak önceki dönem mizanı yok/); assert.match(await soyle('hatırlatma metnini kopyala'), /Hatırlatma hazırlanacak gecikmiş cari yok/); assert.equal(h.el('studyoPanel').dataset.alt, 'yaslandirma');
  assert.match(await soyle('kendi kartlarımı aç'), /Kendi kartlarım: bugün 1 kart\./); assert.equal(h.el('provaPanel').dataset.alt, 'kart'); assert.match(await soyle('zayıf konu kartlarını aç'), /Zayıf konular \(prova\): bugün 0 kart\./); assert.equal(h.db.kartAyar.deste, 'zayif');
  // Eski hızlı sözler aynen: tek sözcük, sekme açma ve "sil"
  assert.match(await soyle('masraf'), /Masraf açıldı/); assert.match(await soyle('kapat'), /Canlı ekrana dönüldü/); assert.ok(!h.acik('masrafPanel')); assert.match(await soyle('ajandayı aç'), /Bölüm açıldı/); assert.match(await soyle('kaydet'), /Kaydedildi/); assert.match(await soyle('sil'), /Silmek için bir kez daha sil de/); assert.equal(h.el('resetBtn').dataset.armed, '1');
  assert.equal(h.giden('llm-start').length, 0, 'hiçbiri modele gitmez');
  const m = src('pwa/mobil.js'); assert.match(m, /const DEFTER_ONCE = new Set\(\['dosya', 'indir', 'kopyala\.ozet', 'alt\.kapat', 'nakit\.aktar', 'mali\.sinifla', 'kart\.deste', 'kart\.form', 'kart\.goster', 'kart\.puan', 'kart\.oku'\]\);/); assert.match(m, /const MIK_ONAYLI = new Set\(\['kart\.sil', 'kart\.sifirla'\]\);/); assert.match(m, /if \(fast && !altIsi\) return executePlan\(fast, said\);/);
  for (const id of ['dosya', 'indir', 'kopyala.ozet', 'alt.kapat', 'nakit.aktar', 'mali.sinifla', 'kart.deste', 'kart.form', 'kart.goster', 'kart.puan', 'kart.oku', 'kart.sil', 'kart.sifirla']) assert.ok(S.KAYIT.some((k) => k.id === id && k.ortam.includes('pwa')), `${id} defterde ve telefonda var`);
});

/* ================= 3) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ / model çağrısı yok; palet kendi başına düğmeye basmaz; sayfada bir kez ve doğru yerde; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/palet.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey|bridge\.(?:invoke|send)/, 'palet yereldir');
  assert.doesNotMatch(k, /\.click\(\)/, 'palet hiçbir düğmeye kendisi basmaz: iş komut motorundadır'); assert.match(k, /window\.sesliKomutYaz\(m\)/);
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/palet.js"').length, 2); assert.ok(sira('arayuz') < sira('palet') && sira('palet') < sira('sesli_niyet') && sira('sesli_niyet') < sira('sesli_komut'));
  const govde = s.slice(s.indexOf('<body')); assert.ok(govde.indexOf('id="paletKutu"') > govde.indexOf('class="aracbar"') && govde.indexOf('id="paletKutu"') > govde.indexOf('id="opaklikKutu"'), 'kutu, sürükleme alanından sonra gelir'); assert.match(s, /#paletKutu, #paletKutu input, \.palet-acik :is\(\.topbar, \.aracbar\) \{ -webkit-app-region: no-drag; \}/, 'açıkken başlığa basış pencereyi taşımaz, kutuyu kapatır'); assert.match(govde, /<div id="paletKutu" role="dialog" aria-label="Komut paleti" hidden>/);
  assert.match(govde, /<button id="paletBtn" type="button" title="[^"]*Ctrl\+K[^"]*" aria-label="Komut paleti" aria-expanded="false" aria-controls="paletKutu"><svg [^>]*aria-hidden="true">/); assert.match(s, /\.goz #paletKutu \{ display: none; \}/);
  assert.equal((s.slice(s.indexOf('class="mod-secici"'), s.indexOf('class="ust-araclar"')).match(/<button/g) || []).length, 6, 'üst sekme sayısı değişmedi');
  const komut = src('renderer/sesli_komut.js'); assert.match(komut, /window\.sesliKomutYaz = \(metin, kaynak = 'palet'\) => calistir\(/); assert.match(komut, /if \(window\.PALET_ACIK && window\.PALET_ACIK\(\)\) \{ window\.PALET_KAPAT\(\); return ok\('Komut paleti kapandı\.'\); \}/);
  const css = src('pwa/mobil.css'); assert.doesNotMatch(css, /#paletBtn \{ display: none/, 'düğme telefonda gizlenmez'); assert.match(css, /\n {2}\.pwa \.ust-araclar > #paletBtn \{ width: 40px; min-width: 40px; height: 40px; min-height: 40px;/, 'dar ekranda öbür iki yuvarlak düğmeyle aynı boy'); assert.doesNotMatch(src('pwa/mobil.js'), /controls\.appendChild\(paletBtn\)/); assert.match(css, /\.pwa #paletKutu \{ position: fixed;/);
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/palet\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); const l = derle.scriptList(s); assert.ok(l.includes('renderer/palet.js')); assert.ok(l.indexOf('renderer/palet.js') < l.indexOf('renderer/sesli_komut.js'));
});
