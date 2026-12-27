'use strict';
// Sesli Komut Motoru ("Hey Copilot, ..."): kayıt defteri, Türkçe/İngilizce ayrıştırma, zincir, güvenlik ve gerçek düğmelere bağlantı.
// Ağ, mikrofon ve gerçek pencere yoktur; arayüz testleri gerçek index.html ile bütün renderer betiklerini sahte sayfada çalıştırır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../renderer/sesli_komut');
const UY = require('../renderer/uyandirma');
const A = require('../main/desktop_agent');
const R = require('../main/rehber_pencere');
const { main } = require('./canli_ortam');
const { sayfaAc, src, kok } = require('./sahte_sayfa');

const ids = (s) => { const r = S.coz(s); return r && r.adimlar ? r.adimlar.map((x) => x.id) : r; };
const tek = (s) => { const r = S.coz(s); assert.ok(r && r.adimlar && r.adimlar.length === 1, `${s} → ${JSON.stringify(r)}`); return r.adimlar[0]; };
const degerler = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !['ekli', 'kesmeli'].includes(k)));

/* ---------- Kalıplardan örnek cümle üretici: defterdeki her kalıp kendi komutuna çözülmeli ---------- */
function uretici(tohum) {
  let t = tohum; const rast = (n) => { t = (Math.imul(t, 1103515245) + 12345) >>> 0; return Math.floor(t / 4294967296 * n); };
  const agac = (kalip) => {
    let h = kalip.replace(/^\?/, ''); while (h.includes('{')) h = h.replace(/\{([A-Z]+)\}/g, (_, m) => `(${S.MAKRO[m]})`);
    const p = h.replaceAll(')/', ') | ').replaceAll('/(', ' | (').match(/<\w+>|[()|?]|[^\s()|?<>]+/g) || []; let i = 0;
    const secim = () => { const l = [sira()]; while (p[i] === '|') { i++; l.push(sira()); } return { s: l }; };
    const sira = () => { const l = []; while (i < p.length && p[i] !== '|' && p[i] !== ')') { let x; const d = p[i++]; if (d === '(') { x = secim(); i++; } else x = d; if (p[i] === '?') { i++; x = { s: [x, { z: [] }] }; } l.push(x); } return { z: l }; };
    return secim();
  };
  const EK = { '~': ['', 'i', 'yi', 'ini', 'da'], '!': ['', 'r', 'sana', 'in', 'abilir'] };
  const yaz = (d, ek) => {
    if (typeof d !== 'string') return d.s ? yaz(d.s[rast(d.s.length)], ek) : d.z.map((x) => yaz(x, ek)).filter(Boolean).join(' ');
    if (d[0] === '<') { const a = d.slice(1, -1); if (S.YER[a]) return yaz(agac(S.YER[a][rast(S.YER[a].length)][1]), ek); return { sayi: String(1 + rast(20)), yuzde: `yüzde ${35 + rast(60)}`, yuzdeye: `yüzde ${35 + rast(60)}'e`, kadar: `yüzde ${5 + rast(20)}`, yil: String(2026 + rast(2)), ad: "Kaya Tekstil'i", metin: 'yazılım' }[a]; }
    const l = d.split('/'); const x = l[rast(l.length)]; const s = x.at(-1); return EK[s] ? x.slice(0, -1) + (ek ? EK[s][rast(EK[s].length)] : '') : x;
  };
  return (kalip, ek) => yaz(agac(kalip), ek);
}
const kaliplar = (k) => [...k.tr, ...k.en].map((x) => (Array.isArray(x) ? x[0] : x));

/* ================= 1) Kayıt defteri ve yardım listesi ================= */
test('Kayıt defteri: her komutta kimlik, grup, Türkçe ve İngilizce kalıp, örnek, ortam ve çalıştırıcı var; kimlikler tekil', () => {
  assert.equal(new Set(S.KAYIT.map((k) => k.id)).size, S.KAYIT.length); assert.ok(S.KAYIT.length >= 100, String(S.KAYIT.length));
  for (const k of S.KAYIT) {
    assert.ok(S.GRUP[k.grup] && k.ad && k.tr.length && k.en.length && k.ornek.length, k.id); assert.equal(typeof k.calistir, 'function', k.id);
    assert.ok(k.ortam.includes('masaustu') && k.ortam.every((x) => ['masaustu', 'pwa'].includes(x)), k.id);
    for (const o of k.ornek) { const r = S.coz(o); assert.equal(r && r.adimlar && r.adimlar[0].id, k.id, `${o} → ${JSON.stringify(r)}`); }
  }
  for (const g of Object.keys(S.GRUP)) assert.ok(S.KAYIT.filter((k) => k.grup === g).length >= 4, g);
});

test('Yardım listesi kayıt defterinin kendisidir: eksik ya da fazla komut yok, telefonda yalnız telefonda çalışanlar', () => {
  for (const ortam of ['masaustu', 'pwa']) {
    const y = S.yardim(ortam).flatMap((g) => g.komutlar); assert.deepEqual(y.map((x) => x.id).sort(), S.KAYIT.filter((k) => k.ortam.includes(ortam)).map((k) => k.id).sort());
    y.forEach((x) => { const k = S.KAYIT.find((z) => z.id === x.id); assert.deepEqual([x.ad, x.ornek], [k.ad, k.ornek]); });
  }
  const p = S.yardim('pwa').flatMap((g) => g.komutlar.map((x) => x.id)); for (const id of ['kamera', 'pencere', 'opaklik.ayarla', 'gizli', 'tiklama', 'ekran.tara', 'uygulama.kapat', 'rehber']) assert.ok(!p.includes(id), id); for (const id of ['goz', 'hiz.sec', 'dosya', 'beyan.donem', 'sirket.kaydet', 'yardim']) assert.ok(p.includes(id), id);
});

test('Envanter: index.html\'deki her düğme, kutu, seçim ve dosya seçici ya bir komuta bağlı ya da nedeni yazılı; defterdeki kimlikler sayfada var', () => {
  const YAZI = 'yazı alanı: içerik elle yazılır'; const DISARIDA = {
    ...Object.fromEntries('dgKeyterms gmModel gmFallbackModel cvText starStories companyUrl companyInfoText jdUrl jdText kimlik_yil kimlik_ilce kimlik_il kimlik_lise kimlik_universite kimlik_smmm kimlik_sirketler kimlik_programlar kimlik_isler kimlik_detay kimlik_askerlik kimlik_ingilizce kimlik_baslama kimlik_ek provaAnswer studyoSoru xmlFirma rehberKisayol'.split(' ').map((x) => [x, YAZI])),
    dgKey: 'API anahtarı sesle girilmez', gmKey: 'API anahtarı sesle girilmez', yedekKeysChk: 'anahtarları düz metin yazan seçenek sesle açılmaz'
  };
  const s = src('index.html'); const govde = s.slice(s.indexOf('<body'), s.indexOf('<script src')); const hepsi = [...govde.matchAll(/<(?:button|input|select|textarea|details)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]); const bagli = new Set(S.KAYIT.flatMap((k) => k.kontrol));
  assert.ok(hepsi.length > 100); for (const id of hepsi) assert.ok(bagli.has(id) !== Object.hasOwn(DISARIDA, id), `${id}: ${bagli.has(id) ? 'hem bağlı hem dışarıda' : 'ne komuta bağlı ne de nedeni yazılı'}`);
  for (const id of bagli) assert.ok(hepsi.includes(id), `${id} sayfada yok`); for (const id of Object.keys(DISARIDA)) assert.ok(hepsi.includes(id), `${id} artık sayfada yok`);
});

test('Envanter: betiklerin sonradan oluşturduğu düğmeler, katalog ve kalem türleri de ya bir komuta bağlı ya da nedeni yazılı', () => {
  const BAGLI = {
    'Kopyala': 'kopyala.cevap', "pinned ? 'Donduruldu' : 'Dondur'": 'cevap.dondur', '+ STAR/Rakam': 'cevap.ornek', 'Kısalt': 'cevap.kisalt', 'EN/TR': 'cevap.cevir', 'Teknik': 'cevap.detay', 'Geri al': 'cevap.geri', 'Düzenle': 'cevap.duzenle', 'Yeniden Üret': 'cevap.yenile', 'Kaydı Sil': 'duzeltme.sil', Kaydet: 'duzenleme', 'İptal': 'duzenleme', q: 'takip.sor', t: 'model.guncel', '`${f.label}: ${f.model} yaz`': 'model.guncel',
    'Öneriyi yaz: ${TL(a.oneri)}': 'beyan.oneri', 'Öneriyi yaz: ${o}': 'beyan.oneri', 'Boş ${bosS.length} tutar bende yok (0 yaz)': 'beyan.sifir', 'Kalem Ekle': 'kalem.ekle', '${ad} (.xlsx)': 'indir', 'KDV-2 Mutabakat': 'indir', 'Kapanış Fişleri': 'indir', 'VUK-TFRS Fark': 'indir', 'Formüllü .xlsx İndir': 'indir', 'Tümünü .xlsx İndir': 'indir', 'Excel (.xlsx) İndir': 'indir', CSV: 'indir', 'Grafiği İndir (PNG)': 'indir',
    'Çıkar': 'xml.belge', 'Aç': 'xml.belge', 'Öncekini Aç': 'xml.belge', 'Listeyi Temizle': 'xml.temizle', 'Düzelt ve Yeniden Hesapla': 'fis.hesapla', 'Ekranda Göster / Doldur': 'fis.doldur', 'Görseli kaldır': 'gorsel.kaldir', 'Python ile doğrula': 'python', 'Teşekkür E-postası': 'rapor', 'Mesajı Kopyala': 'rapor', 'TXT İndir': 'rapor', 'Soruları Güncelle': 'soru.uret', 'Modelle Zenginleştir': 'vaka', 'Vakayı Sil': 'vaka', 'Evet, İçe Aktar': 'onayla', 'Vazgeç': 'vazgec'
  };
  const DISARIDA = { Kaldır: 'elle onaylanmış mevzuat düzeltmesi yalnız elle kaldırılır', Sil: 'kayıtlı düzeltme listesinden silme elle yapılır; son kart için "kaydı sil" vardır', '×': 'kalemi çıkar / paneli kapat komutları aynı işi yapar', purple: 'düğmenin renk sınıfıdır, metni değildir' };
  const bulunan = new Set(); const etiketler = (m) => {
    for (const x of m.matchAll(/\b(?:dugme|xlsx)\((?:[^'"`()]*?,\s*)?(['`])((?:(?!\1)[^\n]){1,80})\1/g)) bulunan.add(x[2]); for (const x of m.matchAll(/\bel\('button',\s*'[^']*',\s*(['`])((?:(?!\1)[^\n]){1,80})\1/g)) bulunan.add(x[2]);
    for (const x of m.matchAll(/(\w+)\s*=\s*document\.createElement\('button'\)/g)) { const y = m.slice(x.index, x.index + 700).match(new RegExp(`\\b${x[1]}\\.textContent\\s*=\\s*([^;\\n]{1,100})`)); if (y) bulunan.add(y[1].replace(/^'([^']*)'$/, '$1')); }
  };
  for (const f of fs.readdirSync(path.join(kok, 'renderer'))) if (f !== 'sesli_komut.js') etiketler(src(`renderer/${f}`)); assert.ok(bulunan.size > 45, String(bulunan.size)); const defter = new Set(S.KAYIT.map((k) => k.id));
  for (const x of bulunan) assert.ok(Object.hasOwn(BAGLI, x) !== Object.hasOwn(DISARIDA, x), `"${x}" düğmesi ne komuta bağlı ne de nedeni yazılı`); for (const x of [...Object.keys(BAGLI), ...Object.keys(DISARIDA)]) assert.ok(bulunan.has(x), `"${x}" artık yok`); for (const id of Object.values(BAGLI)) assert.ok(defter.has(id), id);
  // Kapalı listeler gerçek katalogla birebir: yeni beyanname ya da kalem türü eklenirse söylenişi de eklenmelidir
  const ayni = (yer, l) => assert.deepEqual(S.YER[yer].map((x) => x[0]).sort(), [...l].sort(), yer); const M = require('../renderer/beyanname_motoru.js'); ayni('beyan', M.KATALOG.flatMap((g) => g.kalem.map((k) => k.id))); ayni('kaptur', Object.keys(require('../renderer/kapanis.js').TUR)); ayni('vuktur', Object.keys(require('../renderer/vuk_tfrs.js').KALEM).filter((k) => k !== 'tfrs16b'));
});

test('Uygulamada karşılığı olmayan istekler düğme uydurmaz: tek tek söylenir, listede ve defterde yer almaz', () => {
  const T = { claude: ["Claude'a geç", 'modeli Claude yap'], ustte: ['her zaman üstte tut', 'pencereyi her zaman üstte yap'], akis: ['kaydırmayı başlat', 'otomatik kaydırmayı durdur'], oncekiSoru: ['önceki soru', 'önceki soruya dön'], hazir: ['hazır cevapları aç', 'kavramları göster'], gecmis: ['geçmişi aç'], kompakt: ['kompakt moda geç'], konum: ['pencereyi sağa al', 'pencereyi sol üst köşeye taşı'] };
  assert.deepEqual(Object.keys(T).sort(), S.KARSILIKSIZ.map((x) => x.id).sort()); const defter = new Set(S.KAYIT.map((k) => k.id));
  for (const [id, l] of Object.entries(T)) { assert.ok(!defter.has(id)); for (const c of l) { const r = S.coz(c); assert.equal(r && r.yok && r.yok.id, id, `${c} → ${JSON.stringify(r)}`); assert.ok(r.yok.mesaj.length > 20 && !r.adimlar); } }
});

/* ================= 2) Ayrıştırma ================= */
test('Defterdeki bütün kalıplardan üretilen binlerce cümle, ekli ve eksiz, kendi komutuna çözülür', () => {
  const uret = uretici(20261227); let n = 0; const kotu = [];
  for (const k of S.KAYIT) for (const kalip of kaliplar(k)) for (let i = 0; i < 30; i++) { const c = uret(kalip, i % 3 === 2); if (!c) continue; n++; const r = ids(c); if (JSON.stringify(r) !== JSON.stringify([k.id])) kotu.push(`${k.id}: ${c} → ${JSON.stringify(r)}`); }
  assert.ok(n > 9000, String(n)); assert.deepEqual(kotu.slice(0, 10), []);
});

test('Her kalıp çalıştırıcısına eksiksiz parametre verir: yalnız isteğe bağlı olanlar boş kalabilir', () => {
  const uret = uretici(99); const bos = new Set(); // boş kalabilenler: sıra, gün, ay ya da yıl, dil, model ve şirket adı söylenmemiştir
  for (const k of S.KAYIT) for (const kalip of kaliplar(k)) for (let i = 0; i < 12; i++) { const r = S.coz(uret(kalip, i % 3 === 2)); if (!r || !r.adimlar || r.adimlar[0].id !== k.id) continue; const bak = (x) => x === undefined || Number.isNaN(x) || (!!x && typeof x === 'object' && !(x instanceof RegExp) && Object.values(x).some(bak)); k.calistir(new Proxy({}, { get: () => (...l) => { if (l.some(bak)) bos.add(k.id); assert.ok(!JSON.stringify(l).includes('"undefined"'), k.id); return { ok: true }; } }), r.adimlar[0].p); }
  assert.deepEqual([...bos].sort(), ['beyan.donem', 'beyan.oneri', 'beyan.sifir', 'cevap.cevir', 'form.sec', 'kalem.cikar', 'kalem.ekle', 'kapanis.songun', 'kapanis.ters', 'kv.oran', 'model', 'pencere', 'prova.plan', 'sirket.kaydet', 'uyandirma.hassasiyet', 'xml.belge']);
});

test('Türkçe yazım ve ek farkları: büyük harf, İ/ı/ş/ğ/ü/ö/ç, kesme işareti, "-dan/-tan", kibar söyleyiş', () => {
  const T = {
    'hiz.sec': [['Hızını yavaşa al', { hiz: 'slow' }], ['hızı yavaş yap', { hiz: 'slow' }], ['HIZI YAVAŞA AL', { hiz: 'slow' }], ['hizi yavasa al', { hiz: 'slow' }], ['hızı normale al', { hiz: 'normal' }], ['hızı hızlıya al', { hiz: 'fast' }], ['normalden yavaşa al', { hizden: 'normal', hiz: 'slow' }], ['yavaştan hızlıya geçir', { hizden: 'slow', hiz: 'fast' }], ['yavaşdan hızlıya', { hizden: 'slow', hiz: 'fast' }], ['Hızı yavaşdan hızlıya geçir.', { hizden: 'slow', hiz: 'fast' }], ['tepki hızını normal yap', { hiz: 'normal' }], ['set speed to slow', { hiz: 'slow' }]],
    'hiz.goreli': [['biraz yavaşlat', { yon: -1, miktar: 'az' }], ['Biraz daha hızlandır!', { yon: 1, miktar: 'az' }], ['hızı düşür', { yon: -1 }], ['daha yavaş', { yon: -1 }], ['yavaşlar mısın', { yon: -1 }], ['speed up', { yon: 1 }]],
    goz: [['Göz temasını aç', { ac: true }], ['göz teması aktifleştir', { ac: true }], ['göz temasını başlat', { ac: true }], ['göz temasını açar mısın lütfen', { ac: true }], ['GÖZ TEMASINI KAPAT', { ac: false }], ['goz temasini kapat', { ac: false }], ['normal görünüme dön', { ac: false }], ['turn off eye contact', { ac: false }]],
    'ses.mikrofon': [['Mikrofonu kapatır mısın?', { ac: false }], ['mikrofonu devreye al', { ac: true }]], 'ses.sistem': [['sistem sesini aç', { ac: true }], ['karşı tarafın sesini kapat', { ac: false }]],
    'dinle.ac': [['Dinlemeyi başlat', {}], ['dinlemeye devam et', {}], ['start listening', {}]], 'dinle.dur': [['dinlemeyi duraklat', {}], ['Dinlemeyi durdur.', {}], ['dinlemeyi bırakabilir misin', {}]],
    'opaklik.ayarla': [['opaklığı yüzde yetmişe getir', { yuzde: 70 }], ['Opaklık %70', { yuzde: 70 }], ['opaklığı 85 yap', { yuzde: 85 }], ['şeffaflığı yüzde 30 yap', { yuzde: 70 }], ["opaklığı %60'a indir", { yuzde: 60 }], ['opaklığı yüzde yetmişe düşür', { yuzde: 70 }]],
    'opaklik.goreli': [['opaklığı biraz azalt', { yon: -1, miktar: 'az' }], ['şeffaflığı artır', { yon: -1 }], ['opaklığı yüzde 10 düşür', { yon: -1, kadar: 10 }], ['opaklığı yüzde on artır', { yon: 1, kadar: 10 }]], // "yetmişe" hedef, eksiz "yüzde 10" miktardır
    'yazi.ayarla': [['yazı boyutunu on beş yap', { sayi: 15 }], ['yazı boyutunu sıfırla', { sayi: 13 }]], 'yazi.goreli': [['yazıyı 2 punto büyüt', { yon: 1, kadar: 2 }], ['yazıyı büyüt', { yon: 1 }], ['puntoyu küçült', { yon: -1 }]],
    bolum: [['KDV-2 mutabakatını aç', { ac: true, bolum: 'kdv2' }], ['kdv iki mutabakatını aç', { ac: true, bolum: 'kdv2' }], ['2 No.lu KDV mutabakatını aç', { ac: true, bolum: 'kdv2' }], ['Dönem Sonu Kapanışı aç', { ac: true, bolum: 'kapanis' }], ['VUK–TFRS farkını kapat', { ac: false, bolum: 'vuk' }], ['ertelenmiş vergi tablosunu göster', { ac: true, bolum: 'vuk' }]],
    dosya: [['XML yükle', { dosya: 'xml' }], ['e-fatura yükle', { dosya: 'xml' }], ['fatura görseli yükle', { dosya: 'fatura' }], ['mizanı yükle', { dosya: 'mizan' }], ['muavin yükler misin', { dosya: 'mizan' }], ['yedeği içe aktar', { dosya: 'yedek' }]],
    'beyan.donem': [['dönemi 2027 yap', { yil: 2027 }], ['dönemi iki bin yirmi altı yap', { yil: 2026 }], ['Aralık 2026 dönemini seç', { ay: 12, yil: 2026 }], ['dönemi ağustos yap', { ay: 8 }]],
    'kv.oran': [['KV oranını %12,5 yap', { yuzde: 12.5 }], ['kurumlar vergisi oranını yüzde yirmi beş yap', { yuzde: 25 }], ['kv oranı yüzde on iki buçuk', { yuzde: 12.5 }], ['ka ve oranı üretim', { kvtur: 'uretim' }]],
    'kapanis.songun': [['son gün dahil', { d: 'evet' }], ['son günü dahil et', { d: 'evet' }], ['son günü dahil etme', { d: 'hayir' }], ['bitiş günü hariç', { d: 'hayir' }], ['ikinci kalemde son gün hariç', { d: 'hayir', sira: 2 }]], 'kapanis.ters': [['ters kaydı aç', { d: 'evet' }], ['ters kayıt üretme', { d: 'hayir' }]],
    dil: [['İngilizceye geç', { dil: 'en' }], ['ingilizceye gec', { dil: 'en' }], ["Türkçe'ye dön", { dil: 'tr' }], ['TR-EN moduna geç', { dil: 'trauto' }], ['TR+EN moduna geç', { dil: 'trauto' }]],
    model: [['modeli Neon yap', { model: 'neon' }], ["Gemini Helium'a geç", { model: 'helium' }], ["Gemini'ye geç", { model: 'helium' }]], 'not.al': [['Not al: yarın mizanı kontrol et', { metin: 'yarın mizanı kontrol et' }], ['kur farkını sor diye not al', { metin: 'kur farkını sor' }]],
    'prova.referans': [['cevabı göster', { ac: true }], ['yevmiyeyi gizle', { ac: false }], ['takip sorularını göster', { ac: true }]], yardim: [['Komutları göster', { ac: true }], ['yardım', { ac: true }], ['neler yapabilirsin?', { ac: true }], ['help', { ac: true }]]
  };
  for (const [id, l] of Object.entries(T)) for (const [c, p] of l) { const r = tek(c); assert.equal(r.id, id, c); assert.deepEqual(degerler(r.p), p, c); }
});

test('Şirket adı: "şirketini / şirketi" ve ekler ayrılır, addaki "ve" bölünmez, küçük harf düzelir; dosya ve program adı şirket sayılmaz', () => {
  const ad = (s) => { const r = S.coz(s); return r && r.adimlar && r.adimlar[0].id === 'sirket.kaydet' ? r.adimlar[0].p.ad : null; };
  const T = { 'Borusan şirketini kaydet': 'Borusan', 'Kaya ve Ortakları şirketini kaydet': 'Kaya ve Ortakları', 'nazalı şirketini kaydet': 'Nazalı', "Nazalı'yı şirket olarak kaydet": 'Nazalı', "Borusan'ı kaydet": 'Borusan', "Kaya Ortaklığı'nı şirket olarak kaydet": 'Kaya Ortaklığı', 'borusanı şirket olarak kaydet': 'Borusan', 'arçeliği şirket olarak kaydet': 'Arçelik', "Koç'u kaydet": 'Koç', "Ülker'i şirket olarak kaydeder misin": 'Ülker', "KPMG'yi kaydet": 'KPMG', 'deli deli şirketini kaydet': 'Deli Deli', 'lütfen Kaya Tekstil şirketini kaydet': 'Kaya Tekstil', 'yeni şirket ekle Mavi Deniz': 'Mavi Deniz', 'şirketi Kaya Tekstil olarak kaydet': 'Kaya Tekstil', 'save company Blue Sea': 'Blue Sea' };
  for (const [c, x] of Object.entries(T)) assert.equal(ad(c), x, c);
  for (const c of ["Excel'i kaydet", "PDF'i kaydet", 'toplantıyı kaydet', 'bu belgeyi kaydet', 'videoyu kaydet', "Logo'yu kaydet"]) assert.equal(ad(c), null, c);
  assert.deepEqual(S.coz('Deli Deli şirketini seç').adimlar[0].p, { ad: 'Deli Deli' });
  const l = ['Borusan Holding', 'Borusan Lojistik', 'Fiba Enerji', 'NAZALI']; assert.deepEqual([S.sirketBul('nazalı', l), S.sirketBul('fiba', l), S.sirketBul('borusan', l), S.sirketBul('Koç', l), S.sirketBul('', l)], [{ ad: 'NAZALI', tam: true }, { ad: 'Fiba Enerji' }, { cok: ['Borusan Holding', 'Borusan Lojistik'] }, null, null]);
});

test('Zincir: "ve / sonra / ardından", virgül ve "-ip" ile sıra korunur; anlaşılmayan parça bütün zinciri durdurur', () => {
  const T = { 'göz temasını aç ve hızı yavaşa al': ['goz', 'hiz.sec'], 'ayarları aç, yazıyı büyüt.': ['panel.ayarlar', 'yazi.goreli'], 'dinlemeyi durdur sonra ayarları aç ardından yazıyı büyüt': ['dinle.dur', 'panel.ayarlar', 'yazi.goreli'], 'stüdyoyu açıp XML yükle': ['panel.studyo', 'dosya'], 'göz temasını kapat ve daha sonra provayı aç': ['goz', 'panel.prova'], 'Mizan yükle ve ardından KDV-2 mutabakatını aç': ['dosya', 'bolum'], 'open studio and then slow down': ['panel.studyo', 'hiz.goreli'], 'Kaya ve Ortakları şirketini kaydet ve hızı yavaşa al': ['sirket.kaydet', 'hiz.sec'], 'not al faturayı kontrol et ve ayarları aç': ['not.al', 'panel.ayarlar'], 'not al KDV iadesi ve tevkifat sonra konuşulacak': ['not.al'] };
  for (const [c, l] of Object.entries(T)) assert.deepEqual(ids(c), l, c); assert.equal(S.coz('şirket ekle Kaya ve Ortakları ve kapat').adimlar[0].p.ad, 'Kaya ve Ortakları');
  for (const c of ['hızı yavaşa al ve kapıyı kapat', "göz temasını aç ve YouTube'u aç", 'Borusan şirketini kaydet ve bir şeyler yap']) { const r = S.coz(c); assert.ok(r.hata && !r.adimlar, c); assert.match(r.hata, /Hiçbir adım çalıştırılmadı/); } assert.match(S.coz("göz temasını aç ve YouTube'u aç").hata, /"YouTube'u aç"/);
  assert.match(S.coz(Array(7).fill('yazıyı büyüt').join(' ve ')).hata, /en çok 6/); assert.equal(ids(Array(6).fill('yazıyı büyüt').join(' ve ')).length, 6);
});

test('Uygulama yalnız "uygulamayı kapat" ya da "... kaydet ve kapat" ile kapanır; yalın "kapat" aktif paneli kapatır', () => {
  for (const c of ['uygulamayı kapat', 'Uygulamayı kapatır mısın?', 'uygulamadan çık', 'close the app', 'quit the application']) assert.deepEqual(ids(c), ['uygulama.kapat'], c);
  for (const c of ['Borusan şirketini kaydet ve kapat', "Kaya ve Ortakları şirketini kaydet ve kapat.", "Borusan'ı kaydet sonra kapat", 'şirketi kaydet ardından kapat', 'save company Blue Sea and close']) assert.deepEqual(ids(c), ['sirket.kaydet', 'uygulama.kapat'], c); assert.deepEqual(ids('değişiklikleri kaydet ve kapat'), ['kaydet', 'uygulama.kapat']); assert.deepEqual(ids('kaydet ve kapat'), ['kaydet', 'uygulama.kapat']); assert.deepEqual(ids('Borusan şirketini kaydet ve pencereyi kapat'), ['sirket.kaydet', 'uygulama.kapat']); assert.deepEqual(ids('Borusan şirketini kaydet ve paneli kapat'), ['sirket.kaydet', 'kapat'], 'panel denirse uygulama kapanmaz'); assert.deepEqual(ids('Borusan şirketini kaydet ve ayarları kapat'), ['sirket.kaydet', 'panel.ayarlar']);
  for (const c of ['kapat', 'Kapat.', 'bunu kapat', 'paneli kapat', 'close']) assert.deepEqual(ids(c), ['kapat'], c); assert.deepEqual(ids('ayarları kaydet ve kapat'), ['ayar.kaydet'], 'Ayarlar\'daki "Kaydet ve Kapat" düğmesidir');
  for (const c of ['uygulamayı kapatma', 'uygulamayı kapatmasın', 'uygulamayı kapatmanı', 'uygulamayı kapatıp', 'uygulamayı kapatmak', 'uygulama kapandı', 'exit', 'çıkış', 'programı kapat', 'tamamen kapat', 'görüşmeyi kapat']) assert.ok(!JSON.stringify(ids(c) || '').includes('uygulama.kapat'), c);
  // Defterdeki hiçbir komuttan sonra gelen "kapat", kaydetme dışında uygulamayı kapatmaz
  for (const k of S.KAYIT) { if (['uygulama.kapat', 'not.al'].includes(k.id)) continue; const r = ids(`${k.ornek[0]} ve kapat`); if (r && Array.isArray(r)) assert.equal(r.includes('uygulama.kapat'), !!k.kaydeder, `${k.ornek[0]} ve kapat → ${r}`); }
  const uret = uretici(7); for (const k of S.KAYIT) for (const kalip of kaliplar(k)) for (let i = 0; i < 8; i++) { const r = ids(uret(kalip, i % 2 === 1)); assert.equal(Array.isArray(r) && r.includes('uygulama.kapat'), k.id === 'uygulama.kapat', kalip); }
});

test('Günlük söyleyiş: istekteki her kontrolün birkaç doğal biçimi aynı komuta gider', () => {
  const T = {
    'ses.kaynak': [['çift kanala geç', { kaynak: 'both' }], ['çift ses kaynağına geç', { kaynak: 'both' }], ['sadece mikrofonu dinle', { kaynak: 'mic' }], ['yalnızca sistem sesini dinle', { kaynak: 'system' }]], 'ses.mikrofon': [['mikrofonu sustur', { ac: false }]], 'ekran.tara': [['ekran taraması yap', {}], ['ekran alıntısı', {}], ['ekranı tarat', {}]],
    'cevap.yenile': [['yeniden cevapla', {}], ['tekrar üret', {}]], 'cevap.detay': [['cevabı uzat', {}], ['detay ver', {}]], 'cevap.cevir': [["Türkçeden İngilizceye çevir", { hedef: 'en' }], ['cevabı Türkçe yaz', { hedef: 'tr' }]], dil: [["Türkçeden İngilizceye geç", { dil: 'en' }], ["İngilizceden Türkçeye geç", { dil: 'tr' }], ['Türkçe İngilizce moduna geç', { dil: 'trauto' }], ['dili değiştir', { dil: 'degis' }]],
    kamera: [['kamera modu', { ac: true }]], goz: [['göz teması', { ac: true }]], gizli: [['gizli mod', { ac: true }], ['ekran paylaşımı korumasını aç', { ac: true }]], 'hiz.sec': [['normal hıza dön', { hiz: 'normal' }]], 'opaklik.ayarla': [['opaklığı yarıya indir', { yuzde: 50 }]], 'opaklik.goreli': [['daha saydam yap', { yon: -1 }]], prompter: [['suflörü aç', { ac: true }]],
    dosya: [['XML faturayı yükle', { dosya: 'xml' }], ['muavin defteri yükle', { dosya: 'mizan' }], ['yedekten geri yükle', { dosya: 'yedek' }], ['Excel dosyasını denetle', { dosya: 'denetim' }], ['Excel yükle', { dosya: 'excel' }]], 'fis.hesapla': [['fatura fişini hesapla', {}], ['yeniden hesapla', {}]], 'beyan.donem': [['beyanname dönemini aralık yap', { ay: 12 }]], 'kv.oran': [['kurumlar vergisini yüzde yirmi beş yap', { yuzde: 25 }], ['vergi oranını yüzde 12,5 yap', { yuzde: 12.5 }]],
    'kapanis.ters': [['ters kayıt', { d: 'evet' }], ['ters kayıt hayır', { d: 'hayir' }]], 'kur.onay': [['vergi kuru onayı', {}]], 'prova.ekle': [['bu faturayı provaya ekle', {}]], vaka: [['zenginleştir', { d: 'zengin' }]], indir: [['fişi excel olarak indir', { d: 'xlsx' }], ['kapanış fişlerini indir', { d: 'xlsx', b: 'kapanis' }], ['VUK TFRS fark tablosunu indir', { d: 'xlsx', b: 'vuk' }]], yardim: [['komut listesi', { ac: true }]], 'uygulama.kapat': [['uygulamayı tamamen kapat', {}]],
    'beyan.katalog': [['KDV beyannamesini aç', { ac: true, beyan: 'kdv1' }], ['2 No.lu KDV beyannamesini aç', { ac: true, beyan: 'kdv2' }], ['bir numaralı KDV beyannamesini aç', { ac: true, beyan: 'kdv1' }], ['muhtasar ve prim hizmet beyannamesini aç', { ac: true, beyan: 'muhsgk' }], ['konaklama vergisi beyannamesini listeden çıkar', { ac: false, beyan: 'konaklama' }]], 'beyan.bolum': [['geçici vergi doldurma rehberini aç', { ac: true, beyan: 'gecici', beyanbolum: 'rehber' }], ['KDV taslağını gizle', { ac: false, beyan: 'kdv1', beyanbolum: 'tablo' }]], 'beyan.sifir': [['muhtasar boş tutarlarına sıfır yaz', { beyan: 'muhsgk' }]], 'beyan.oneri': [['ikinci öneriyi yaz', { sira: 2 }]],
    'kalem.ekle': [['gider tahakkuku kalemi ekle', { b: 'kapanis', kaptur: 'giderTah' }], ['izin karşılığı kalemi ekle', { b: 'vuk', vuktur: 'izin' }]], 'kalem.cikar': [['birinci kalemi çıkar', { b: '', sira: 1 }]], 'form.sec': [['ikinci kalemde yöntemi ay esası yap', { b: 'kapanis', e: 'Yöntem', d: 'ay', sira: 2 }], ['gider hesabını 770 yap', { b: 'kapanis', e: 'Gider hesabı', sayi: 770 }], ['kâr beklentisi yok', { b: 'vuk', e: 'Gelecekte yeterli', d: 'hayir' }]], 'form.alan': [['binek otomobil seçimini evet yap', { ad: 'binek otomobil', metin: 'evet' }]], 'secim.metin': [['kayıt türünü demirbaş yap', { d: 'kayitTuru', metin: 'demirbaş' }], ['karşı hesabı kasa yap', { d: 'karsiHesap', metin: 'kasa' }], ['belgelerin türünü mal alımı yap', { d: 'topluTur', metin: 'mal alımı' }]],
    'xml.belge': [['listedeki ikinci belgeyi aç', { d: 'ac', sira: 2 }], ['birinci XML belgesini çıkar', { d: 'cikar', sira: 1 }], ['önceki belgeyi aç', { d: 'onceki' }]], 'gorsel.kaldir': [['yüklenen görseli kaldır', {}]], python: [['hesabı Python ile kontrol et', {}]], 'fis.doldur': [['yevmiyeyi ekrana yaz', {}]], rapor: [['teşekkür maili yaz', { d: 'Teşekkür E-postası' }]], 'prova.madde': [['plandaki birinci konuyu sor', { d: 'sor', sira: 1 }]], 'model.guncel': [['önceki modele dön', { d: 'onceki' }]],
    'sirket.kaydet': [['Kaya Tekstil adında bir şirket kaydet', { ad: 'Kaya Tekstil' }], ['Kaya Tekstil adlı şirketi kaydet', { ad: 'Kaya Tekstil' }], ['yeni şirket ekle Kaya Tekstil', { ad: 'Kaya Tekstil' }]], 'not.al': [['not tut yarın ara', { metin: 'yarın ara' }]]
  };
  for (const [id, l] of Object.entries(T)) for (const [c, p] of l) { const r = S.coz(c); assert.ok(r && r.adimlar, c); assert.deepEqual([r.adimlar.map((x) => x.id), r.adimlar[0].p], [[id], p], c); }
});

test('Seçenek adı sözcük sözcük de bulunur; tek sonuç yoksa seçilmez', () => {
  const T = Object.values(require('../renderer/fatura.js').TUR).map((x) => x.ad); const K = ['320 Satıcılar (veresiye)', '102 Banka', '100 Kasa (nakit)', '309 Şirket kredi kartı'];
  for (const [c, l, ad] of [['mal alımı', T, 'Alış: ticari mal'], ['demirbaş alımı', T, 'Alış: demirbaş'], ['pazarlama gideri', T, 'Gider / hizmet: pazarlama ve satış'], ['bankalar', K, '102 Banka'], ['nakit', K, '100 Kasa (nakit)'], ['102', K, '102 Banka']]) assert.equal((S.secenekBul(c, l) || {}).ad, ad, c);
  for (const c of ['iade', 'kira', 'satış', 'üretim gideri']) assert.ok(S.secenekBul(c, T).cok.length > 1, c); for (const c of ['', 'uydurma', 'bu', 'x']) assert.equal(S.secenekBul(c, T), null, c);
});

test('Olumsuz söz, günlük konuşma ve mülakat cümlesi komut sayılmaz', () => {
  for (const c of ['dinlemeyi durdurma', 'göz temasını kapatma', 'sohbeti temizleme', 'Borusan şirketini silme', 'hızı yavaşlatma', 'şirketi kaydetme', 'ayarları açma', 'KDV iadesi nasıl yapılır', 'ben üç yıl muhasebede çalıştım', 'mizanı her ay kontrol ederdim', 'kapatma provasını yaptık', 'hızlı bir ay kapanışı yaptık', 'yavaş yavaş öğrendim', 'müşterinin sistem sesini duymadım', 'ayarlar menüsünden cari hesabı açtım', 'excel kullanıyorum', 'notlarımı inceledim', 'cevap vermek zor', 'we closed the books in five days', 'I opened the settings', 'tell me about yourself', 'what is the VAT rate', '', '   ', '...', null, undefined, 42]) assert.ok(!(S.coz(c) || {}).adimlar, `${c} → ${JSON.stringify(ids(c))}`);
});

test('Doğrusal ve sınırlı iş: saldırgan ve çok uzun sözlerde takılma yok, 400 karakteri aşan söz komut değildir', () => {
  const uzun = ['a'.repeat(200000), 've '.repeat(60000), 'şirketini kaydet ve '.repeat(20000), "'".repeat(100000), 'İ'.repeat(100000), '1,'.repeat(80000), 'hey copilot '.repeat(20000)]; const t0 = process.hrtime.bigint(); for (const x of uzun) assert.equal(S.coz(x), null); for (const x of uzun) UY.ayir(x.slice(0, 4000));
  for (const x of ['kaydet ve '.repeat(39), 'şirketini '.repeat(39), 'a ve b ve '.repeat(39), 'yirmi bir bin yüz '.repeat(22), "x'i ".repeat(99), 'biraz daha '.repeat(36), 'kapat, '.repeat(57), 'not al '.repeat(57), 've sonra ardından '.repeat(22), 'yap '.repeat(99), 'kaydedip '.repeat(44)]) S.coz(x); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 2500, `${ms} ms`); assert.equal(S.coz(`${'ç'.repeat(395)} uygulamayı kapat`), null); const k = src('renderer/sesli_komut.js'); assert.ok(!/new RegExp\(/.test(k), 'sözden düzenli ifade üretilmez');
});

/* ================= 3) Zincir motoru ================= */
const sahteU = (ek = {}) => { const iz = []; const u = new Proxy({ ortam: 'masaustu', dinliyor: () => false, ...ek }, { get: (h, k) => (k in h ? h[k] : (...a) => { iz.push([k, ...a]); return { ok: true, mesaj: String(k) }; }) }); return { u, iz }; };
test('Zincir motoru: sonraki adım, öncekinin asenkron işi bittikten sonra başlar', async () => {
  const sira = []; let bit; const { u } = sahteU({ dosya: async () => { sira.push('seçici'); return { ok: true, mesaj: 'Seçici', bitis: new Promise((r) => { bit = () => { sira.push('okundu'); r({ ok: true }); }; }) }; }, bolum: async () => { sira.push('bölüm'); return { ok: true, mesaj: 'Bölüm' }; }, sec: () => { sira.push('hız'); return { ok: true }; } });
  const s = S.zincir(S.coz('mizan yükle ve KDV-2 mutabakatını aç sonra hızı yavaşa al').adimlar, u, {}); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); assert.deepEqual(sira, ['seçici']); bit(); const r = await s; assert.deepEqual([sira, r.ok, r.yapilan], [['seçici', 'okundu', 'bölüm', 'hız'], true, ['dosya', 'bolum', 'hiz.sec']]);
});

test('Zincir motoru: ilk adım başarısızsa kapatma çalışmaz ve kullanıcı uyarılır; hata fırlatan ve sonradan başarısız olan adım da durdurur', async () => {
  const adimlar = S.coz('Borusan şirketini kaydet ve kapat').adimlar; const DURUM = { 'kayıt hatası': () => ({ ok: false, mesaj: 'Diske yazılamadı.' }), istisna: () => { throw new Error('beklenmedik'); }, 'sonradan başarısız': () => ({ ok: true, bitis: Promise.resolve({ ok: false, mesaj: 'Yarıda kaldı.' }) }), 'sonradan istisna': () => ({ ok: true, bitis: Promise.reject(new Error('koptu')) }) };
  for (const [ad, f] of Object.entries(DURUM)) { const m = []; let kapandi = 0; const { u } = sahteU({ sirketKaydet: async () => f(), cik: () => { kapandi++; return { ok: true }; } }); const r = await S.zincir(adimlar, u, { bildir: (b) => m.push(b) }); assert.deepEqual([r.ok, r.adim, kapandi], [false, 0, 0], ad); assert.equal(m.at(-1).tur, 'err'); assert.match(m.at(-1).mesaj, /Sonraki adım çalıştırılmadı: Uygulamayı kapat/, ad); }
  const sira = []; const { u } = sahteU({ sirketKaydet: async (x) => { sira.push(`kayıt ${x}`); return { ok: true }; }, cik: () => { sira.push('kapat'); return { ok: true }; } }); assert.equal((await S.zincir(adimlar, u)).ok, true); assert.deepEqual(sira, ['kayıt Borusan', 'kapat']);
});

test('Zincir motoru: silen ve korumayı kapatan komutlar onay ister, onaysız hiçbir şey yapmaz; telefonda masaüstü komutu nazikçe reddedilir', async () => {
  for (const c of ['sohbeti temizle', 'Borusan şirketini sil', 'gizli modu kapat', 'kayıtlı düzeltmeyi sil']) { const { u, iz } = sahteU(); const m = []; const l = S.coz(`${c} ve yazıyı büyüt`).adimlar; const r = await S.zincir(l, u, { bildir: (b) => m.push(b.mesaj) }); assert.deepEqual([iz, r.onay], [[], l], c); assert.match(m[0], /Onaylamak için "Hey Copilot, onayla" de/); await S.zincir(r.onay, u, { onayli: true }); assert.equal(iz.length, 2, 'onaydan sonra zincirin kalanı da çalışır'); }
  { const { u, iz } = sahteU(); assert.equal((await S.zincir(S.coz('gizli modu aç').adimlar, u)).onay, undefined); assert.equal(iz.length, 1); } { const { u } = sahteU({ dinliyor: () => true }); assert.ok((await S.zincir(S.coz('uygulamayı yenile').adimlar, u)).onay, 'dinlerken yenileme sorulur'); }
  for (const k of S.KAYIT.filter((x) => !x.ortam.includes('pwa'))) { const { u, iz } = sahteU({ ortam: 'pwa' }); const m = []; const r = await S.zincir(S.coz(k.ornek[0]).adimlar.slice(0, 1), u, { bildir: (b) => m.push(b) }); assert.deepEqual([r.ok, iz.length], [false, 0], k.id); assert.equal(m[0].tur, 'info'); assert.match(m[0].mesaj, /yalnız bilgisayar sürümünde/); }
});

/* ================= 4) Arayüz: gerçek düğmeler ================= */
// Sözü ana sürecin gönderdiği kanaldan verir ve iş bitene kadar saati ilerletir
async function soyle(h, m, ms = 3000) { if (m) h.yay('sesli-komut', m); for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); }
test('Ekran: hız, dil, mod, ses, prompter, göz teması, kamera, opaklık ve yazı gerçek kutulara yazılır, her komut kısa bildirim gösterir', async () => {
  const h = sayfaAc(); const v = (id) => h.el(id).value; const T = [
    ['Hızı yavaşa al', () => [v('paceSelect'), h.db.speechPace], ['slow', 'slow']], ['yavaşdan hızlıya', () => v('paceSelect'), 'fast'], ['biraz yavaşlat', () => v('paceSelect'), 'normal'], ['İngilizceye geç', () => h.db.speechLang, 'en'], ['dili değiştir', () => h.db.speechLang, 'tr'], ['dili değiştir', () => h.db.speechLang, 'en'], ['TR EN moduna geç', () => h.db.speechLang, 'trauto'], ['dili değiştir', () => h.db.speechLang, 'trauto'], ['Teknik moda geç', () => h.db.answerMode, 'tech'],
    ['Ses kaynağını çift yap', () => h.db.audioSource, 'both'], ['Mikrofonu kapat', () => h.db.audioSource, 'system'], ['Mikrofonu aç', () => h.db.audioSource, 'both'], ['Sistem sesini kapat', () => h.db.audioSource, 'mic'], ['Otomatik cevabı kapat', () => h.run('autoMode'), false], ['Otomatik cevabı aç', () => h.run('autoMode'), true], ['Prompterı kapat', () => h.db.teleprompter, false],
    ['Göz temasını aç', () => h.belge.classList.contains('goz'), true], ['Kamera modunu aç', () => [h.belge.classList.contains('goz'), h.el('camBtn').classList.contains('auto-on')], [false, true]], ['Kamera modunu kapat', () => h.el('camBtn').classList.contains('auto-on'), false],
    ['Opaklığı yüzde 70 yap', () => [v('opacitySlider'), h.giden('set-opacity').at(-1)[1]], ['0.7', '0.7']], ['opaklığı yüzde yirmi yap', () => v('opacitySlider'), '0.35'], ['Opaklığı biraz artır', () => v('opacitySlider'), '0.4'], ['opaklığı yüzde 20 artır', () => v('opacitySlider'), '0.6'], ["opaklığı %50'ye düşür", () => v('opacitySlider'), '0.5'], ['Yazıyı büyüt', () => h.db.ansFontSize, '14px'], ['yazı boyutunu 40 yap', () => h.db.ansFontSize, '16px'], ['Yazı boyutunu sıfırla', () => h.db.ansFontSize, '13px']
  ];
  for (const [c, f, d] of T) { h.el('toastBar').textContent = ''; const m = await soyle(h, c); assert.deepEqual(f(), d, c); assert.match(m, /^🎤 .{3,}/u, c); assert.ok(h.el('toastBar').classList.contains('komut'), 'şeritte de görünür'); }
  assert.match(await soyle(h, 'mikrofonu kapat'), /Tek ses kaynağı/); assert.equal(h.db.audioSource, 'mic'); assert.match(src('index.html'), /\.goz #toastBar:not\(\.err\):not\(\.komut\) \{ display: none !important; \}/); assert.equal(h.giden('llm-start').length, 0);
});

test('Ekran: kapalı (devre dışı) kutu ve düğmeye dokunulmaz, nedeni söylenir', async () => {
  const h = sayfaAc(); h.el('mode').disabled = true; const v = h.el('mode').value; assert.match(await soyle(h, 'modu STAR yap'), /kullanılamıyor/); assert.equal(h.el('mode').value, v); h.el('xmlBtn').disabled = true; assert.match(await soyle(h, 'XML yükle'), /hâlâ okunuyor/); assert.equal(h.cagri.filter((c) => c[1] === 'dosya').length, 0);
});

test('Ekran: gizli mod yalnız onayla kapanır; pencere ve tıklama geçişi sabit kanaldan gider; onayın süresi dolar', async () => {
  const h = sayfaAc(); const islem = () => h.cagri.filter((c) => c[0] === 'sesli-islem').map((c) => c.slice(1)); await soyle(h, 'gizli modu kapat'); assert.equal(h.run('isProt'), true); assert.match(h.toast(), /Onaylamak için/); await soyle(h, 'onayla'); assert.deepEqual([h.run('isProt'), h.giden('set-protection').at(-1)], [false, ['set-protection', false]]); assert.match(h.toast(), /KAPALI/); await soyle(h, 'gizli modu aç'); assert.equal(h.run('isProt'), true);
  await soyle(h, 'gizli modu kapat'); await soyle(h, 'vazgeç'); await soyle(h, 'onayla'); assert.equal(h.run('isProt'), true); await soyle(h, 'gizli modu kapat'); await soyle(h, 'yazıyı büyüt'); await soyle(h, 'onayla'); assert.equal(h.run('isProt'), true, 'araya başka komut girince onay düşer'); await soyle(h, 'gizli modu kapat', 20000); await soyle(h, 'onayla'); assert.equal(h.run('isProt'), true, 'süre doldu');
  await soyle(h, 'pencereyi gizle'); await soyle(h, 'pencereyi göster'); h.bridge.invoke = async (...a) => { h.cagri.push(a); if (a[1] === 'tiklama') h.yay('click-through-changed', a[2]); return true; }; await soyle(h, 'tıklama geçişini aç'); assert.deepEqual(islem(), [['gizle', undefined], ['goster', undefined], ['tiklama', true]]); assert.ok(h.el('popupRoot').classList.contains('ghost'));
});

test('Ekran: paneller ve araçlar açılır, aynı anda tek panel; yalın "kapat" sırayla panel → mod → hiçbiri, uygulamayı kapatmaz', async () => {
  const h = sayfaAc(); const P = { settings: 'Ayarları aç', notesPanel: 'Notları aç', provaPanel: 'Provayı aç', studyoPanel: 'Stüdyoyu aç', beyanPanel: 'Beyannameyi aç', komutPanel: 'Komutları göster' }; const acik = () => Object.keys(P).filter(h.acik);
  for (const [id, c] of Object.entries(P)) { await soyle(h, c); assert.deepEqual(acik(), [id], c); } const l = h.el('komutListe').textContent; S.yardim('masaustu').forEach((g) => g.komutlar.forEach((k) => assert.ok(l.includes(k.ad) && l.includes(k.ornek[0]), k.id)));
  await soyle(h, 'göz temasını aç'); assert.deepEqual(acik(), []); await soyle(h, 'Ayarları aç'); assert.deepEqual([acik(), h.belge.classList.contains('goz')], [['settings'], false], 'şeritte panel görünmez: önce şeritten çıkılır'); await soyle(h, 'göz temasını aç'); await soyle(h, 'kapat'); assert.equal(h.belge.classList.contains('goz'), false); assert.match(await soyle(h, 'kapat'), /uygulamayı kapat/); assert.equal(h.giden('quit-app').length, 0);
  for (const [c, i] of [['KDV-2 mutabakatını aç', 0], ['dönem sonu kapanışı aç', 1], ['VUK TFRS farkını aç', 2]]) { await soyle(h, c); assert.ok(h.acik('beyanPanel') && h.el('donemAraclar').children[i].open, c); }
});

test('Ekran: dönem, KV oranı, son gün, ters kayıt gerçek formu değiştirir; olmayan yıl ve belirsiz kalem değiştirilmez', async () => {
  const h = sayfaAc(); const alan = (ad, n = 0) => h.el('donemAraclar').querySelectorAll('.st-form label').filter((x) => x.firstElementChild.textContent.startsWith(ad))[n]?.querySelector('select, input')?.value;
  await soyle(h, 'dönemi Aralık 2026 yap'); assert.deepEqual([h.el('beyanAy').value, h.el('beyanYil').value], ['12', '2026']); assert.match(await soyle(h, 'dönemi 2028 yap'), /2026 ya da 2027/); assert.equal(h.el('beyanYil').value, '2026');
  assert.match(await soyle(h, 'KV oranını yüzde 25 yap'), /Uygulanan oran %25/); assert.equal(alan('Kurumlar vergisi oranı'), 'genel'); assert.match(await soyle(h, 'KV oranını %12,5 yap'), /kapsam sorusunu yanıtla/); assert.deepEqual([alan('Kurumlar vergisi oranı'), alan('Farkın kapanacağı yıl'), alan('Kapsam dışı')], ['uretim', '2027', '']); assert.match(await soyle(h, 'kapsam dışı üretim hayır'), /%12,5/); assert.match(await soyle(h, 'kv oranı yüzde 22'), /%22/); assert.deepEqual([alan('Kurumlar vergisi oranı'), alan('Özel oran')], ['ozel', '22']);
  assert.match(await soyle(h, 'son gün dahil'), /kalem yok/); await soyle(h, 'kapanış kalemi ekle'); await soyle(h, 'son gün dahil'); assert.equal(alan('Bitiş günü'), 'evet'); assert.match(await soyle(h, 'ters kayıt üretme'), /tahakkuku/); h.el('donemAraclar').children[1].querySelectorAll('select').at(-1).value = 'giderTah'; await soyle(h, 'kapanış kalemi ekle'); await soyle(h, 'ters kayıt üretme'); assert.equal(alan('Ertesi dönem başı ters kayıt'), 'hayir');
  assert.match(await soyle(h, 'son gün hariç'), /2 kalem var/); assert.deepEqual([alan('Bitiş günü', 0), alan('Bitiş günü', 1)], ['evet', '']); await soyle(h, 'ikinci kalemde son gün hariç'); assert.deepEqual([alan('Bitiş günü', 0), alan('Bitiş günü', 1)], ['evet', 'hayir']); assert.equal(h.giden('llm-start').length, 0);
});

test('Ekran: beyanname kataloğu, kart bölümleri ve dönem sonu formu sesle yönetilir; hangisi olduğu belirsizse sorulur, ilk bulunan basılmaz', async () => {
  const h = sayfaAc(); const kart = (id) => h.el('beyanSonuc').children.find((x) => x.dataset.beyan === id); const bolumler = (id) => kart(id).children.filter((x) => x.tagName === 'DETAILS'); const kalem = (i) => h.el('donemAraclar').children[i].querySelectorAll('.st-kart').filter((x) => x.querySelectorAll('button').some((b) => b.textContent === '×')).length; const secim = (ad) => h.el('beyanPanel').querySelectorAll('.st-form label').filter((l) => l.textContent.startsWith(ad)).map((l) => l.querySelector('select').value);
  await soyle(h, 'dönemi Aralık 2026 yap'); assert.match(await soyle(h, 'konaklama beyannamesini ekle'), /Konaklama: açık/); assert.equal(bolumler('konaklama')[0].open, true); assert.match(await soyle(h, 'konaklama taslak tablosunu aç'), /taslak tablosu/); assert.match(await soyle(h, 'konaklama beyannamesini çıkar'), /listeden çıkarıldı/); assert.equal(kart('konaklama'), undefined); assert.match(await soyle(h, 'konaklama beyannamesini çıkar'), /listede değil/);
  await soyle(h, 'muhtasar eksik bilgilerini aç'); await soyle(h, 'KDV beyannamesini aç'); assert.ok(kart('muhsgk') && kart('kdv1') && !kart('kdv2')); assert.match(await soyle(h, 'boş tutarlara sıfır yaz'), /2 beyannamede boş tutar var/); assert.match(await soyle(h, 'KDV boş tutarlarına sıfır yaz'), /0 yazıldı/); const dolu = (id) => kart(id).querySelectorAll('[data-k]').filter((x) => x.value === '0').length; assert.ok(dolu('kdv1') > 1); assert.equal(dolu('muhsgk'), 0); assert.match(await soyle(h, 'mizan sağlığını aç'), /Önce mizan/); assert.match(await soyle(h, 'öneriyi yaz'), /öneri yok/);
  assert.match(await soyle(h, 'gider tahakkuku kalemi ekle'), /Kalem eklendi: .*Gider tahakkuku/); assert.match(await soyle(h, 'yöntemi ay esası yap'), /Yöntem: Ay esası/); assert.deepEqual(secim('Yöntem'), ['ay']); await soyle(h, 'gider hesabını 760 yap'); assert.deepEqual(secim('Gider hesabı'), ['760']); assert.match(await soyle(h, 'gider hesabını 999 yap'), /Bu seçenek yok.*770/); assert.deepEqual(secim('Gider hesabı'), ['760']);
  await soyle(h, 'kapanış kalemi ekle'); assert.equal(kalem(1), 2); assert.match(await soyle(h, 'yöntem seçimini gün esası yap'), /2 yerde var/); assert.match(await soyle(h, 'kapanış kalemini çıkar'), /2 tane var/); assert.equal(kalem(1), 2); await soyle(h, 'birinci kalemi çıkar'); assert.equal(kalem(1), 1); assert.match(await soyle(h, 'beşinci kalemi çıkar'), /1 tane var/); assert.equal(kalem(1), 1);
  assert.match(await soyle(h, 'kıdem tazminatı kalemi ekle'), /Kıdem tazminatı karşılığı/); assert.match(await soyle(h, 'kalemi çıkar'), /Hangi bölüm/); assert.deepEqual([kalem(1), kalem(2)], [1, 1]); await soyle(h, 'kâr beklentisi var'); await soyle(h, 'yasal mahsup hakkı yok'); await soyle(h, 'farkın kapanacağı yılı 2028 yap'); assert.deepEqual([secim('Gelecekte yeterli'), secim('Yasal mahsup'), secim('Farkın kapanacağı')], [['evet'], ['hayir'], ['2028']]); assert.match(await soyle(h, 'farkın kapanacağı yılı 2035 yap'), /Olanlar: 2027, 2028, 2029/); assert.match(await soyle(h, 'sektörü perakende yap'), /erakende/); assert.notEqual(h.el('beyanSektor').value, ''); await soyle(h, 'sektörü otomatik yap'); assert.equal(h.el('beyanSektor').value, ''); assert.match(await soyle(h, 'vergi seçimini genel yap'), /Birden çok seçim uyuyor/); assert.match(await soyle(h, 'uydurma seçimini evet yap'), /adlı seçim yok/); await soyle(h, 'VUK TFRS kalemini çıkar'); assert.equal(kalem(2), 0);
});

test('Ekran: defterden gelen öneri yalnız istenince ve yalnız açık bölümde yazılır; açık plan, sonradan eklenen ilanla yenilenir', async () => {
  const h = sayfaAc(); const metin = Buffer.from('Tarih;Fiş No;Hesap Kodu;Hesap Adı;Borç;Alacak\n15.03.2026;4;180.01;Kasko 15.03.2026-15.03.2027;36.500,00;\n15.03.2026;4;102.01;Banka;;36.500,00', 'utf8'); const f = h.el('beyanDosya'); f.files = [{ name: 'muavin.csv', size: metin.length, arrayBuffer: async () => new Uint8Array(metin).buffer }]; f.ates('change'); await soyle(h, '', 1500);
  const oneriler = () => h.el('beyanPanel').querySelectorAll('button').filter((x) => /^Öneriyi yaz/.test(x.textContent)).length; await soyle(h, 'dönemi Aralık 2026 yap'); await soyle(h, 'dönem sonu kapanışı aç'); assert.equal(oneriler(), 3); await soyle(h, 'dönem sonu kapanışı kapat'); assert.match(await soyle(h, 'birinci öneriyi yaz'), /öneri yok/); assert.equal(oneriler(), 3, 'kapalı bölümdeki öneri basılmaz');
  await soyle(h, 'dönem sonu kapanışı aç'); assert.match(await soyle(h, 'öneriyi yaz'), /3 tane var \(36\.500,00 · 15\.03\.2026 · 15\.03\.2027\)/); assert.equal(oneriler(), 3); for (const n of [2, 1, 0]) { await soyle(h, 'birinci öneriyi yaz'); assert.equal(oneriler(), n); } assert.match(h.el('donemAraclar').textContent, /Toplam Borç = Toplam Alacak/, 'öneriler yazılınca fiş çıkar ve denktir');
  await soyle(h, 'ilan planını aç'); assert.equal(h.el('planList').children.length, 0); h.el('jdText').value = 'Genel muhasebe uzmanı aranıyor. KDV beyannamesi, mizan kontrolü, dönem sonu kapanış, SAP FI ve İngilizce beklenir.'; await soyle(h, 'ilan planını aç'); assert.ok(h.el('planList').children.length > 2); assert.match(await soyle(h, 'plandaki birinci konuyu sor'), /soruldu/); assert.match(await soyle(h, 'plandaki ikinci konuyu hazır işaretle'), /hazır olarak işaretlendi/);
});

// En küçük geçerli UBL-TR faturası
const ublFatura = (no, sira, tutar) => { const T = (ad, v) => `<cbc:${ad} currencyID="TRY">${v.toFixed(2)}</cbc:${ad}>`; const taraf = (ad, vkn) => `<cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">${vkn}</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>${ad}</cbc:Name></cac:PartyName></cac:Party>`; const kdv = tutar / 5; const vergi = `<cac:TaxTotal>${T('TaxAmount', kdv)}<cac:TaxSubtotal>${T('TaxableAmount', tutar)}${T('TaxAmount', kdv)}<cbc:Percent>20</cbc:Percent><cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:UBLVersionID>2.1</cbc:UBLVersionID><cbc:CustomizationID>TR1.2.1</cbc:CustomizationID><cbc:ProfileID>TICARIFATURA</cbc:ProfileID><cbc:ID>${no}</cbc:ID><cbc:CopyIndicator>false</cbc:CopyIndicator><cbc:UUID>F47AC10B-58CC-4372-A567-${String(sira).padStart(12, '0')}</cbc:UUID><cbc:IssueDate>2026-11-12</cbc:IssueDate><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode><cbc:LineCountNumeric>1</cbc:LineCountNumeric><cac:AccountingSupplierParty>${taraf('Örnek A.Ş.', '1234567890')}</cac:AccountingSupplierParty><cac:AccountingCustomerParty>${taraf('Deneme Ltd. Şti.', '9876543217')}</cac:AccountingCustomerParty>${vergi}<cac:LegalMonetaryTotal>${T('LineExtensionAmount', tutar)}${T('TaxExclusiveAmount', tutar)}${T('TaxInclusiveAmount', tutar + kdv)}${T('PayableAmount', tutar + kdv)}</cac:LegalMonetaryTotal><cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>${T('LineExtensionAmount', tutar)}${vergi}<cac:Item><cbc:Name>Kırtasiye</cbc:Name></cac:Item><cac:Price>${T('PriceAmount', tutar)}</cac:Price></cac:InvoiceLine></Invoice>`; };
test('Ekran: XML listesi ve fiş kartı: sıra numarasıyla açılır, türü ve karşı hesabı sesle seçilir; mükerrer zinciri durdurur', async () => {
  const h = sayfaAc(); const f = h.el('xmlDosya'); const yukle = async (...l) => { f.files = l.map(([ad, x]) => { const b = Buffer.from(x, 'utf8'); return { name: ad, size: b.length, arrayBuffer: async () => new Uint8Array(b).buffer }; }); f.ates('change'); await soyle(h, '', 1500); }; const kartlar = () => h.el('studyoSonuc').querySelectorAll('.st-kart'); const secili = (ad) => { const l = kartlar()[0].querySelectorAll('.st-form label').find((x) => x.textContent.startsWith(ad)); return l && l.querySelector('select').value; };
  assert.match(await soyle(h, 'listedeki birinci belgeyi aç'), /Listede XML belgesi yok/); assert.match(await soyle(h, 'kayıt türünü demirbaş yap'), /Açık bir fiş kartı yok/); await yukle(['a.xml', ublFatura('AAA2026000000001', 1, 1000)], ['b.xml', ublFatura('BBB2026000000002', 2, 2000)]); assert.equal(kartlar().length, 0);
  assert.match(await soyle(h, 'listedeki ikinci belgeyi aç'), /fişi açıldı/); assert.equal(kartlar().length, 1); assert.match(kartlar()[0].textContent, /BBB2026000000002/); assert.match(await soyle(h, 'listedeki beşinci belgeyi aç'), /2 tane var/); assert.match(await soyle(h, 'kayıt türünü demirbaş yap'), /Alış: demirbaş/); assert.equal(secili('Karşı hesap'), '320'); assert.match(await soyle(h, 'karşı hesabı kasa yap'), /100 Kasa/); assert.equal(secili('Karşı hesap'), '100'); assert.match(await soyle(h, 'karşı hesabı uydurma yap'), /seçeneklerde yok/); assert.equal(secili('Karşı hesap'), '100'); assert.match(await soyle(h, 'belgelerin türünü mal alımı yap'), /en az iki XML belgesi/); assert.match(await soyle(h, 'fişi hesapla'), /Fiş güncel/);
  assert.match(await soyle(h, 'yevmiye fişini kopyala'), /kopyalandı/); const pano = h.giden('clipboard-write').at(-1)[1]; assert.match(pano, /255[\s\S]*191[\s\S]*100/); const topla = pano.split('\n').at(-1).split('\t'); assert.equal(topla[2], topla[3], 'Borç = Alacak'); assert.equal(topla[2], '2.400,00');
  h.yay('sesli-komut', 'XML yükle ve yazıyı büyüt'); await soyle(h, '', 400); const y = h.db.fontSize; await yukle(['a2.xml', ublFatura('AAA2026000000001', 1, 1000)]); assert.match(h.toast(), /mükerrer belge.*Sonraki adım çalıştırılmadı/); assert.equal(h.db.fontSize, y); assert.match(await soyle(h, 'önceki belgeyi aç'), /Önceki belgenin fişi açıldı/); assert.match(kartlar()[0].textContent, /AAA2026000000001/);
  assert.match(await soyle(h, 'birinci XML belgesini çıkar'), /çıkarıldı/); assert.match(await soyle(h, 'belgeyi listeden çıkar'), /çıkarıldı/); assert.match(await soyle(h, 'belgeyi listeden çıkar'), /Listede XML belgesi yok/);
});

test('Ekran: dosya seçici masaüstünde ana sürecin sabit listesiyle açılır, telefonda düğme işaretlenir; seçim iptalse zincir durur', async () => {
  const h = sayfaAc(); const son = () => h.cagri.filter((c) => c[0] === 'sesli-islem' && c[1] === 'dosya').at(-1); for (const [c, id, p] of [['XML yükle', 'xmlBtn', 'studyoPanel'], ['fatura görseli yükle', 'studyoGorselBtn', 'studyoPanel'], ['muavin yükle', 'beyanDosyaBtn', 'beyanPanel'], ['yedek yükle', 'yedekImportBtn', 'settings']]) { await soyle(h, c); assert.deepEqual([son()[2], h.acik(p)], [id, true], c); assert.ok(src('index.js').includes(`'${id}'`)); }
  h.yay('sesli-komut', 'mizan yükle ve yazıyı büyüt'); for (let i = 0; i < 40; i++) { await h.tik(); h.ilerlet(25); } assert.equal(h.db.ansFontSize, undefined, 'seçim beklenir'); h.el('beyanDosya').ates('cancel'); for (let i = 0; i < 40; i++) { await h.tik(); h.ilerlet(25); } assert.equal(h.db.ansFontSize, undefined); assert.match(h.toast(), /Dosya seçilmedi.*çalıştırılmadı/);
  assert.equal((await soyle(h, 'Excel dosyasını denetle'), son()[2]), 'studyoDosyaBtn'); await soyle(h, 'beyannameyi aç'); await soyle(h, 'Excel yükle'); assert.equal(son()[2], 'beyanDosyaBtn', 'Beyanname açıkken Excel mizandır');
  // Yedek seçilse de onaylanmadan zincir ilerlemez; bozuk yedek ve üst üste aynı hata da kapatmayı durdurur
  const sec = async (y, metin) => { await soyle(y, 'yedekten geri yükle ve uygulamayı kapat', 500); const f = y.el('yedekFile'); f.files = [{ size: 10, text: async () => metin }]; f.ates('change'); return soyle(y, '', 1500); };
  const y = sayfaAc({ seed: { cheatNotes: 'eski' } }); assert.match(await sec(y, y.run("window.YEDEK.create({ ...store.data, speechPace: 'slow' })")), /Yedek henüz uygulanmadı.*onayla.*çalıştırılmadı: Uygulamayı kapat/); assert.equal(y.giden('quit-app').length, 0); await soyle(y, 'onayla'); assert.deepEqual([y.db.speechPace, y.giden('reload-app').length], ['slow', 1]);
  let dolu = true; const b = sayfaAc({ invoke: { 'export-backup': () => { if (dolu) throw new Error('disk dolu'); return 'yedek.json'; } } }); assert.match(await sec(b, '{bozuk'), /[.!?] Sonraki adım çalıştırılmadı: Uygulamayı kapat/); b.el('yedekExportBtn').click(); await soyle(b, '', 200); assert.match(b.toast(), /^Yedek alınamadı: disk dolu/); assert.match(await soyle(b, 'yedek al ve uygulamayı kapat'), /^🎤 Yedek alınamadı: disk dolu.*çalıştırılmadı/); assert.equal(b.giden('quit-app').length, 0);
  b.el('yedekExportBtn').click(); await soyle(b, '', 200); assert.ok(b.el('toastBar').classList.contains('err')); dolu = false; await soyle(b, 'yedek al ve yazıyı büyüt'); assert.equal(b.db.ansFontSize, '14px', 'ekrandaki eski hata yeni işi başarısız saydırmaz');
  const t = sayfaAc({ mobil: true }); t.run("window.sesliKomutAyir('interviewer', {is_final:true}, 'x')"); await telefondaSoyle(t, 'XML yükle'); assert.ok(t.el('xmlBtn').classList.contains('sesli-isaret')); assert.match(t.toast(), /işaretli düğmeye dokun/); assert.equal(t.cagri.filter((c) => c[0] === 'sesli-islem').length, 0);
});

test('Ekran: fatura fişi provaya eklenir, kopyalanır, Excel iner; veri yoksa uydurulmaz ve nedeni söylenir', async () => {
  const h = sayfaAc(); for (const [c, re] of [['provaya ekle', /yok/], ['Excel indir', /hazır tablo ya da fiş yok/], ['yevmiye fişini kopyala', /yok/], ['fişi hesapla', /yok/], ['vergi kurunu onayla', /yok/], ['mükerrer listesini temizle', /yok/], ['modelle zenginleştir', /Açık vaka yok/], ['son cevabı kopyala', /kartı yok/]]) assert.match(await soyle(h, c), re, c); assert.equal(h.giden('clipboard-write').length, 0);
  await soyle(h, 'sektörel yevmiyeyi oluştur'); await soyle(h, 'yevmiye fişini kopyala'); const pano = h.giden('clipboard-write').at(-1)[1]; assert.match(pano, /Borç\tAlacak/); assert.ok(pano.split('\n').length > 3); await soyle(h, 'Excel indir'); assert.equal(h.cagri.filter((c) => c[0] === 'xlsx-write').length, 1);
  await soyle(h, 'sonraki soru'); const q = h.el('provaQ').textContent; assert.match(q, /^\[.+\] .+/); await soyle(h, 'cevabı göster'); assert.ok(h.el('provaResult').querySelector('.prova-ref')); await soyle(h, 'cevabı gizle'); assert.equal(h.el('provaResult').querySelector('.prova-ref'), null); await soyle(h, 'sonraki soru'); assert.notEqual(h.el('provaQ').textContent, q);
});

test('Ekran: şirket kaydı diske yazıldıktan SONRA uygulama kapanır; yazılamazsa kapanmaz ve uyarılır', async () => {
  const h = sayfaAc(); await soyle(h, 'Kaya ve Ortakları şirketini kaydet ve kapat'); assert.deepEqual([h.db.lastCompany, Object.keys(h.db.companyProfiles)], ['Kaya ve Ortakları', ['Kaya ve Ortakları']]); assert.deepEqual(h.events.at(-1), ['quit-app']); assert.ok(h.cagri.some((c) => c[0] === 'db-flush')); const kayit = h.events.findIndex((e) => e[0] === 'db-set' && e[1] === 'companyProfiles'); assert.ok(kayit >= 0 && kayit < h.events.length - 1);
  for (const d of [{ writeFailed: true }, { readOnly: true }, { pending: true }, null]) { const k = sayfaAc({ invoke: { 'db-flush': () => { if (!d) throw new Error('kanal koptu'); return d; } } }); const m = await soyle(k, 'Borusan şirketini kaydet ve kapat'); assert.equal(k.giden('quit-app').length, 0, JSON.stringify(d)); assert.match(m, /diske kaydedilemedi.*Sonraki adım çalıştırılmadı: Uygulamayı kapat/); assert.ok(k.el('toastBar').classList.contains('err')); }
  const u = sayfaAc(); await soyle(u, 'uygulamayı kapat'); assert.equal(u.giden('quit-app').length, 1); const g = sayfaAc(); await soyle(g, 'gmKey şirketini kaydet ve kapat'); assert.equal(g.giden('quit-app').length, 0, 'yasak ad');
});

test('Ekran: şirket seçilir, silmek onay ve tam ad ister; ilan önceki şirketten taşınmaz; not aktif şirkete yazılır', async () => {
  const h = sayfaAc({ seed: { jdProfiles: { 'Fiba Enerji': 'Enerji muhasebesi ilanı' } } }); await soyle(h, 'fiba şirketini seç'); assert.deepEqual([h.run('activeCompanyKey'), h.el('jdText').value], ['Fiba Enerji', 'Enerji muhasebesi ilanı']); await soyle(h, 'Borusan şirketini kaydet'); assert.deepEqual([h.run('activeCompanyKey'), h.el('jdText').value, h.db.jdProfiles.Borusan], ['Borusan', '', undefined]); await soyle(h, 'not al: kapanış sorulacak'); assert.equal(h.db.companyNotes.Borusan, 'kapanış sorulacak');
  assert.match(await soyle(h, 'olmayan şirketini seç'), /kayıtlı değil/); assert.equal(h.run('activeCompanyKey'), 'Borusan'); await soyle(h, 'fiba şirketini sil'); assert.match(await soyle(h, 'onayla'), /tam adını söyle/); assert.ok(h.db.jdProfiles['Fiba Enerji']); await soyle(h, 'Fiba Enerji şirketini sil'); assert.ok(h.db.jdProfiles['Fiba Enerji'], 'onaydan önce silinmez'); await soyle(h, 'onayla'); assert.equal(h.db.jdProfiles['Fiba Enerji'], undefined); assert.equal(h.run('activeCompanyKey'), 'Borusan');
  await soyle(h, 'modeli Neon yap'); assert.deepEqual([h.db.gmModel, h.db.gmFallbackModel], ['gemini-4-neon', 'gemini-helium']); assert.match(await soyle(h, 'modeli Claude yap'), /Claude modeli yok/); assert.equal(h.db.gmModel, 'gemini-4-neon'); await soyle(h, 'şirket seçimini kaldır'); assert.equal(h.run('activeCompanyKey'), 'Genel');
});

test('Ekran: cevap kartı komutları son karttaki düğmelere basar; sohbet onaysız silinmez', async () => {
  const h = sayfaAc(); h.run("showCard('Askerlik durumunuz nedir?', 'Askerlikten muafım.', 'instant', 'ANLIK', 'full')"); const kart = () => h.el('answerBox').querySelectorAll('.qa-card'); assert.equal(kart().length, 1); await soyle(h, 'son cevabı kopyala'); assert.deepEqual(h.giden('clipboard-write').at(-1), ['clipboard-write', 'Askerlikten muafım.']); await soyle(h, 'cevabı dondur'); assert.ok(kart()[0].classList.contains('pinned')); await soyle(h, 'dondurmayı kaldır'); assert.ok(!kart()[0].classList.contains('pinned')); await soyle(h, 'cevabı düzenle'); assert.ok(kart()[0].querySelector('.edit-ta')); await soyle(h, 'düzenlemeyi iptal et'); assert.equal(kart()[0].querySelector('.edit-ta'), null);
  await soyle(h, 'sohbeti temizle'); assert.equal(kart().length, 1); await soyle(h, 'onayla'); assert.equal(kart().length, 0);
});

// Son model isteğini yanıtlar; metin yoksa bağlantı kopar
const yanit = (h, metin) => { const id = h.giden('llm-start').at(-1)[1]; const y = (o) => h.yay('llm-event', id, o); if (!metin) { y({ t: 'error', message: 'kopuk' }); return; } y({ t: 'head', status: 200 }); y({ t: 'data', d: new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: metin }] }, finishReason: 'STOP' }] })}\n\n`) }); y({ t: 'end' }); };
test('Ekran: zincir cevabın bitmesini bekler; "cevabı yenile ve kopyala" yeni cevabı kopyalar, cevap yarım kalırsa kopyalamaz', async () => {
  const h = sayfaAc({ seed: { gmKey: 'demo' } }); const pano = () => h.giden('clipboard-write').map((x) => x[1]); h.run("showCard('Dönemsellik ilkesini nasıl uygularsınız?', 'Eski cevap.', 'instant', 'ANLIK', 'full')");
  assert.match(await soyle(h, 'cevabı yenile ve son cevabı kopyala', 1000), /Cevap yeniden üretiliyor/, 'bildirim iş sürerken görünür'); assert.deepEqual(pano(), []); yanit(h, 'Gideri ait olduğu aya yazarım.'); await soyle(h, '', 1500); assert.deepEqual(pano(), ['Gideri ait olduğu aya yazarım.']); assert.match(h.toast(), /yeniden üretiliyor · Son cevap kopyalandı/);
  await soyle(h, 'cevabı kısalt ve son cevabı kopyala', 1000); assert.equal(pano().length, 1); yanit(h, 'Gideri ayına yazarım.'); await soyle(h, '', 1500); assert.equal(pano().at(-1), 'Gideri ayına yazarım.');
  for (const c of ['cevabı yenile', 'cevabı kısalt']) { const n = pano().length; await soyle(h, `${c} ve son cevabı kopyala`, 1000); for (let i = 0; i < 5; i++) { yanit(h); await soyle(h, '', 3000); } assert.equal(pano().length, n, c); assert.match(h.toast(), /[.!?] Sonraki adım çalıştırılmadı: Son cevabı kopyala/, c); }
  assert.match(await soyle(h, 'kurtarma cümlesini kapat'), /Açık kurtarma cümlesi yok/);
  const n = pano().length; await soyle(h, 'cevabı yenile ve son cevabı kopyala', 1000); await soyle(h, 'hızı yavaşa al', 1000); yanit(h, 'Yeni cevap.'); await soyle(h, '', 1500); assert.equal(pano().length, n, 'yeni komut bekleyen zinciri bitirir'); assert.equal(h.db.speechPace, 'slow');
});

/* ================= 5) Mülakat güvenliği: komut sözü soru akışına girmez ================= */
function canli({ seed = {}, kaynak = 'both', mobil = false } = {}) {
  const h = sayfaAc({ seed: { uyandirma: true, gmKey: 'demo', ...seed }, mobil }); const roller = kaynak === 'both' ? ['interviewer', 'candidate'] : ['interviewer'];
  h.run(`$('audioSource').value='${kaynak}'; isListening=true; for (const role of ${JSON.stringify(roller)}) { pipelines[role]={role,sourceKind:role==='candidate'||'${kaynak}'==='mic'?'mic':'system',closed:false,kind:'pcm',stream:{active:true},ring:[],ringBytes:0}; connectChannel(role,'demo'); }`); h.sockets.forEach((s) => s.open());
  const son = (r) => { h.sockets.filter((s) => s.readyState === 0).forEach((s) => s.open()); return h.sockets.filter((s) => s.readyState === 1).at(roller.indexOf(r) - roller.length); }; // hız ya da dil değişince soketler yenilenir
  const akis = async (ms = 3000) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } };
  const iz = () => h.run('({ soru: pendingTranscript + latestInterimText, aday: candidateLiveText, gecmis: sessionHistory.map((x) => x.q || x.spoken).join("|"), son: [...recentFinals.interviewer, ...recentFinals.candidate].map((x) => x.tokens.join(" ")).join("|"), baglam: recentStatementContext, transkript: document.getElementById("transcriptBox").textContent, gorusme: GORUSME_HAFIZA ? JSON.stringify(GORUSME_HAFIZA.durum()) : "" })');
  const once = h.giden('llm-start').length; // açılıştaki model yoklaması sayılmaz
  return { ...h, llm: () => h.giden('llm-start').length - once, aday: () => son('candidate'), gorusmeci: () => son('interviewer'), akis, iz, tetik: () => h.giden('uyandirma-tetik') };
}
async function telefondaSoyle(h, m) { h.run("isListening = true; pipelines.interviewer = { role: 'interviewer', sourceKind: 'mic', stream: { active: false } };"); assert.equal(h.run(`window.sesliKomutAyir('interviewer', { is_final: true, speech_final: true }, ${JSON.stringify(`Hey Copilot, ${m}`)})`), null); for (let t = 0; t < 3000; t += 25) { await h.tik(); h.ilerlet(25); } }

test('Yarım kalan komut sözü öteki kanalı susturmaz; görüşmeci "Hey Copilot" dediyse mikrofona sızan yankısı komut sayılmaz', async () => {
  const h = canli({ seed: { autoMode: false } }); h.aday().de('Hey Copilot Kaya ve', { speech_final: false }); h.gorusmeci().de('Tevkifatlı faturayı nasıl kaydedersiniz?'); assert.match(h.iz().soru + h.iz().gecmis + h.iz().son, /evkifat/i); h.aday().de('Ortakları şirketini kaydet'); await h.akis(); assert.equal(h.db.lastCompany, 'Kaya ve Ortakları');
  const y = canli(); y.gorusmeci().de('Hey Copilot diye bir programınız mı var?', { speech_final: false }); y.aday().de('hey copilot hızı yavaşa al'); await y.akis(); assert.equal(y.db.speechPace, undefined, 'yankı komut değildir'); const z = canli(); z.aday().de('hey copilot hızı yavaşa al'); await z.akis(); assert.equal(z.db.speechPace, 'slow');
});

test('Dinle açıkken (Çift): aday kanalındaki komut çalışır; transkript, hafıza, bağlam ve modele hiçbir parçası girmez', async () => {
  const h = canli(); for (const m of ['hey', 'hey copilot', 'hey copilot hızı yavaşa', 'hey kopaylıt hızı yavaşa al']) h.aday().de(m, { is_final: false, speech_final: false }); h.aday().de('Hey Copilot, hızı yavaşa al.'); await h.akis(); assert.equal(h.db.speechPace, 'slow'); assert.doesNotMatch(JSON.stringify(h.iz()), /copilot|kopaylıt|yavaş/i); assert.deepEqual([h.llm(), h.tetik().length], [0, 0]); assert.equal(h.iz().aday, '', '"hey" ara metni ekranda kalmaz');
  h.aday().de('Üç yıl muhasebede çalıştım. Hey Copilot, yazıyı büyüt.'); await h.akis(); assert.equal(h.db.ansFontSize, '14px'); assert.match(h.iz().gecmis, /Üç yıl muhasebede çalıştım/); assert.doesNotMatch(JSON.stringify(h.iz()), /copilot|büyüt/i, 'yalnız komut parçası ayrılır');
  h.aday().de('Hey Copilot Kaya ve Ortakları', { speech_final: false }); h.aday().de('şirketini kaydet ve yazıyı büyüt', {}); await h.akis(); assert.deepEqual([h.db.lastCompany, h.db.ansFontSize], ['Kaya ve Ortakları', '15px'], 'iki parçada gelen söz birleşir'); assert.doesNotMatch(JSON.stringify(h.iz()), /Kaya/);
});

test('Dinle açıkken: görüşmeci kanalı komut veremez, hoparlörden sızan söz çalışmaz; ayar kapalıyken söz sıradan konuşmadır', async () => {
  const h = canli(); h.gorusmeci().de('Hey Copilot, uygulamayı kapat.'); await h.akis(500); h.aday().de('hey copilot uygulamayı kapat'); await h.akis(); assert.deepEqual([h.giden('quit-app').length, h.tetik().length], [0, 0]); await h.akis(20000); h.aday().de('Hey Copilot, göz temasını aç.'); await h.akis(); assert.ok(h.belge.classList.contains('goz'));
  const k = canli({ seed: { uyandirma: false } }); k.aday().de('Hey Copilot, uygulamayı kapat.'); await k.akis(); assert.deepEqual([k.giden('quit-app').length, k.tetik().length], [0, 0]); assert.match(k.iz().gecmis, /Copilot/); const s = canli({ kaynak: 'system' }); s.gorusmeci().de('Hey Copilot, uygulamayı kapat.'); await s.akis(); assert.equal(s.giden('quit-app').length, 0);
});

test('Tek mikrofon ve telefon: komut soru sayılmaz; önündeki gerçek soru normal cevaplanır; sonraki soru kaybolmaz', async () => {
  for (const mobil of [false, true]) {
    const h = canli({ kaynak: 'mic', mobil }); h.gorusmeci().de('hey copilot göz', { is_final: false, speech_final: false }); h.gorusmeci().de('Hey Copilot, göz temasını aç.'); await h.akis(); assert.ok(h.belge.classList.contains('goz'), String(mobil)); assert.doesNotMatch(JSON.stringify(h.iz()), /copilot|göz temas/i); assert.deepEqual([h.llm(), h.el('answerBox').querySelectorAll('.qa-card').length], [0, 0]);
    h.gorusmeci().de('Askerlik durumunuz nedir? Hey Copilot, hızı yavaşa al.'); await h.akis(); assert.equal(h.db.speechPace, 'slow'); assert.match(h.iz().gecmis, /Askerlik durumunuz nedir\?$/); assert.doesNotMatch(JSON.stringify(h.iz()), /copilot|yavaş/i);
  }
});

test('Yalnız "Hey Copilot" denirse sıradaki söz komuttur; uzun konuşma ve gerçek soru normal akışa döner; süre dolunca biter', async () => {
  const h = canli(); h.aday().de('Hey Copilot.'); assert.deepEqual(h.tetik(), [['uyandirma-tetik', '']]); await h.akis(700); h.aday().de('yazıyı büyüt'); await h.akis(); assert.equal(h.db.ansFontSize, '14px'); assert.deepEqual(h.cagri.filter((c) => c[0] === 'sesli-islem').at(-1), ['sesli-islem', 'rehber', undefined], 'aynı sözü bekleyen çubuk kapanır'); assert.doesNotMatch(JSON.stringify(h.iz()), /büyüt/);
  h.aday().de('Hey Copilot.'); await h.akis(300); h.aday().de("Excel'i aç"); await h.akis(300); assert.doesNotMatch(h.iz().gecmis, /Excel/, 'rehberin komutu da kayda girmez'); const uzun = 'Bu arada ben üç yıl boyunca aylık kapanışta görev aldım ve mizanı her ay kontrol ettim.'; h.aday().de('Hey Copilot.'); await h.akis(300); h.aday().de(uzun); await h.akis(300); assert.ok(h.iz().gecmis.includes(uzun)); h.aday().de('Hey Copilot.'); await h.akis(9000); h.aday().de('yazıyı büyüt'); await h.akis(); assert.equal(h.db.ansFontSize, '14px', 'süre dolduktan sonra "Hey Copilot" gerekir');
  const m = canli({ kaynak: 'mic' }); m.gorusmeci().de('Hey Copilot.'); await m.akis(300); m.gorusmeci().de('Askerlik durumunuz nedir?'); await m.akis(); assert.match(m.iz().gecmis, /Askerlik durumunuz/); m.yay('uyandirma-olay', { mesgul: true }); m.gorusmeci().de("Excel'i aç"); await m.akis(500); assert.doesNotMatch(JSON.stringify(m.iz()), /Excel/, 'rehber dinlerken söylenen söz soru akışına sızmaz'); m.gorusmeci().de('Kendinizi tanıtır mısınız?'); await m.akis(); assert.match(m.iz().gecmis, /tanıtır/); m.yay('uyandirma-olay', { mesgul: false });
});

test('Uygulamanın olmayan söz Ekran Rehberi\'ne metniyle gider; aynı söz iki yoldan duyulursa bir kez çalışır; telefonda nazikçe bildirilir', async () => {
  const h = canli(); h.aday().de("Hey Copilot, YouTube'u aç."); assert.deepEqual(h.tetik().at(-1), ['uyandirma-tetik', "YouTube'u aç."]); h.run("channelHandles.candidate.lang = 'en'"); h.aday().de('Hey Copilot, blah blah.'); assert.deepEqual(h.tetik().at(-1), ['uyandirma-tetik', ''], 'İngilizce hattın Türkçe dökümü rehbere verilmez');
  h.aday().de('Hey Copilot, yazıyı büyüt.'); await h.akis(500); h.yay('sesli-komut', 'yazıyı büyüt'); await h.akis(500); assert.equal(h.db.ansFontSize, '14px'); await h.akis(5000); h.yay('sesli-komut', 'yazıyı büyüt'); await h.akis(500); assert.equal(h.db.ansFontSize, '15px');
  const t = sayfaAc({ mobil: true }); await telefondaSoyle(t, 'Kaya Tekstil şirketini kaydet ve kapat'); assert.equal(t.db.lastCompany, 'Kaya Tekstil'); assert.match(t.toast(), /Şirket kaydedildi: Kaya Tekstil · Uygulamayı kapat: yalnız bilgisayar sürümünde/, 'yarıda kalan zincirde yapılan adım da görünür');
  await telefondaSoyle(t, 'kamera modunu aç'); assert.match(t.toast(), /yalnız bilgisayar sürümünde/); await telefondaSoyle(t, 'uygulamayı kapat'); assert.match(t.toast(), /yalnız bilgisayar sürümünde/); await telefondaSoyle(t, "YouTube'u aç"); assert.match(t.toast(), /tanımadım/); assert.ok(!t.events.some((e) => /^(?:uyandirma|quit|toggle|goz-modu)/.test(e[0])) && !t.cagri.some((c) => c[0] === 'sesli-islem')); assert.equal(t.el('sesliKomutChk').checked, true); await telefondaSoyle(t, 'sesli uyandırmayı kapat'); assert.equal(t.db.sesliKomut, false); assert.equal(t.run("window.sesliKomutAyir('interviewer', { is_final: true }, 'Hey Copilot, hızı yavaşa al')"), 'Hey Copilot, hızı yavaşa al');
});

/* ================= 6) Ana süreç: rehber yönlendirmesi ve sabit kanallar ================= */
function rehberOturumu(ek = {}) {
  const ipc = new EventEmitter(); const pencereler = []; const giden = []; const belge = []; const acilan = []; let serit = null; let ayar = { dgKey: 'd' };
  class BrowserWindow extends EventEmitter { constructor() { super(); this.log = []; this.webContents = Object.assign(new EventEmitter(), { send: (k, v) => this.log.push(v), setWindowOpenHandler() {} }); pencereler.push(this); } isDestroyed() { return !!this.oldu; } destroy() { this.oldu = true; this.emit('closed'); } loadFile() { return Promise.resolve(); } }
  for (const f of ['setContentProtection', 'setIgnoreMouseEvents', 'setAlwaysOnTop', 'setBounds', 'showInactive', 'focus', 'setFocusable', 'setOpacity']) BrowserWindow.prototype[f] = () => {};
  const r = R.olustur({ win32: false, kok: '/x', korumali: () => true, ayar: () => ayar, istek: async () => { throw new Error('ağ yok'); }, uygulama: (s) => giden.push(s), belge: (b) => belge.push(b.komut), serit: () => serit, ...ek, electron: { BrowserWindow, ipcMain: ipc, clipboard: {}, app: { getPath: () => '/x' }, shell: { openExternal: async (u) => { acilan.push(u); } }, globalShortcut: { register() {}, unregister() {} }, desktopCapturer: {}, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1000, height: 600 } }) } } });
  return { r, giden, belge, acilan, serit: (v) => { serit = v; }, ayar: (v) => { ayar = v; }, hazir: () => ipc.emit('rehber-hazir', { sender: pencereler.at(-1).webContents }), son: () => pencereler.at(-1) };
}
const tik2 = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => { setImmediate(r); }); };
test('Rehber: "Hey Copilot" ile gelen uygulama komutu ana pencereye gider ve çubuk kapanır; model ve ekran görüntüsü kullanılmaz', async () => {
  for (const c of ['hızı yavaşa al', 'ayarları aç', 'Borusan şirketini kaydet ve kapat', 'uygulamayı kapat', 'sistem sesini aç', 'kapat', 'onayla', 'her zaman üstte tut', 'hızı yavaşa al ve kapıyı kapat']) { const o = rehberOturumu(); o.r.uyan(); await o.r.komut(`Hey Copilot, ${c}`); assert.deepEqual([o.giden, o.r.durum()], [[c], 'kapali'], c); }
  for (const [c, u] of [["YouTube'u aç", 'https://www.youtube.com/'], ["Google'da KDV ara", 'https://www.google.com/search?q=KDV']]) { const o = rehberOturumu(); o.r.uyan(); o.r.komut(c); await tik2(); assert.deepEqual([o.giden, o.acilan], [[], [u]], c); o.r.kapat(); }
  const b = rehberOturumu(); b.r.uyan(); await b.r.komut('ekrandaki faturayı işle'); assert.deepEqual([b.giden, b.belge], [[], ['ekrandaki faturayı işle']]); const k = rehberOturumu(); k.ayar({ dgKey: 'd', rehberKisayollar: 'Ayarları = https://ornek.com/ayar' }); k.r.uyan(); k.r.komut('Ayarları aç'); await tik2(); assert.deepEqual([k.giden, k.acilan], [[], ['https://ornek.com/ayar']], 'kullanıcının kendi kısayolu önce gelir'); k.r.kapat();
});

test('Rehber: belirsiz söz masaüstünde kalır, şerit açıkken cevabı kaydırır; kısayolla açılan rehber eski anlamını korur', () => {
  const bak = (s, ek) => S.uygulamanin(s, { masaustu: A.masaustuSozu, ...ek }); const u = { uyandirildi: true };
  for (const s of ['aşağı kaydır', 'en alta in', 'kaydet', 'pencereyi kapat', "YouTube'u aç", 'sesi biraz kıs', 'yeni sekme aç', 'pencereyi küçült', 'geri al', 'kopyala', 'şu hatayı işaretle', 'e-fatura aç', "Excel'e geç", 'müziği durdur']) assert.equal(bak(s, u), false, s); assert.equal(bak('aşağı kaydır', { ...u, serit: true }), true);
  for (const s of ['ayarları aç', 'göz temasını aç', 'stüdyoyu aç', 'kapat', 'durdur', 'yazıyı büyüt', 'mizan yükle', 'cevabı aşağı kaydır', 'not al yarın ara']) assert.equal(bak(s, u), true, s);
  for (const s of ['kapat', 'iptal', 'onayla', 'yazıyı büyüt', 'ayarları aç', 'aşağı kaydır', 'mizan yükle', 'ekranı tara']) assert.equal(bak(s, { serit: true }), false, `kısayol: ${s}`); for (const s of ['göz temasını aç', 'hızı yavaşa al', 'Borusan şirketini kaydet']) assert.equal(bak(s, {}), true, `kısayol: ${s}`);
  assert.deepEqual(['göz temasını aç', 'uydurma programı aç', 'hesap makinesini aç', 'pencereyi büyüt'].map(A.masaustuSozu), [false, false, true, true]);
});

test('Rehber: Dinle açıkken aynı nefeste söylenen masaüstü komutu beklemeden çalışır; ekrana bakacak söz için çubuk dinler; komut ana pencerede çalışınca çubuk kapanır', async () => {
  const o = rehberOturumu(); assert.equal(o.r.uyan("YouTube'da KDV ara"), true); o.hazir(); await tik2(); assert.deepEqual(o.acilan, ['https://www.youtube.com/results?search_query=KDV']); assert.equal(o.son().log.find((x) => x.basla).sessiz, true, 'ikinci mikrofon açılmaz'); o.r.kapat();
  const e = rehberOturumu(); e.r.uyan('şu hatayı işaretle'); e.hazir(); await tik2(); assert.deepEqual([e.r.durum(), e.son().log.find((x) => x.basla).sessiz], ['dinliyor', undefined]); e.r.birak(); assert.equal(e.r.durum(), 'kapali'); e.r.ac(); e.r.birak(); assert.equal(e.r.durum(), 'dinliyor', 'kısayolla açılan çubuğa dokunulmaz'); e.r.kapat();
  const h = rehberOturumu(); assert.equal(h.r.uyan('hızı yavaşa al ve kapıyı kapat'), true); assert.deepEqual([h.giden, h.r.durum()], [['hızı yavaşa al ve kapıyı kapat'], 'kapali'], 'anlaşılmayan parçayı ana pencere söyler');
});

test('Ana süreç: "sesli-islem" yalnız ana pencereden ve sabit listeden; dosya düğmesi kullanıcı hareketiyle basılır; beyaz listeler', async () => {
  const h = main(); const iz = []; let gorunur = true; const wc = { isDestroyed: () => false, send: (...a) => iz.push(a), executeJavaScript: async (...a) => { iz.push(['js', ...a]); } }; const w = { webContents: wc, isDestroyed: () => false, isVisible: () => gorunur, hide: () => { gorunur = false; }, showInactive: () => { gorunur = true; }, focus: () => iz.push(['odak']), setContentProtection() {}, setAlwaysOnTop() {}, setIgnoreMouseEvents: (...a) => iz.push(['fare', ...a]) }; h.run('(w) => { win = w; }')(w); const ben = { sender: wc }; const is = (...a) => h.ipc['sesli-islem'](ben, ...a);
  await assert.rejects(() => h.ipc['sesli-islem']({ sender: {} }, 'gizle'), /İzin verilmeyen pencere/); for (const ad of ['__proto__', 'constructor', 'toString', 'kapat', '', undefined]) await assert.rejects(() => is(ad), /Bilinmeyen işlem/, String(ad)); assert.equal(gorunur, true); await is('gizle'); assert.equal(gorunur, false); await is('goster'); assert.equal(gorunur, true);
  iz.length = 0; await is('tiklama', true); assert.deepEqual([iz[0][1], iz[1]], [true, ['click-through-changed', true]]); await is('tiklama', false); for (const id of ['saveSettings', 'quitAppBtn', "x');alert(1)//", '', null, '__proto__']) await assert.rejects(() => is('dosya', id), /Bilinmeyen dosya/, String(id)); gorunur = false; iz.length = 0; await is('dosya', 'xmlBtn'); assert.equal(gorunur, true); assert.deepEqual(iz.at(-1), ['js', "document.getElementById('xmlBtn').click()", true]);
  const s = src('index.html'); for (const id of ['xmlBtn', 'studyoGorselBtn', 'studyoDosyaBtn', 'beyanDosyaBtn', 'yedekImportBtn']) { await is('dosya', id); assert.ok(s.includes(`id="${id}"`), id); } let duyulan; h.run('(r) => { rehber = r; }')({ uyan: (x) => { duyulan = x; return true; }, birak() { iz.push(['birak']); } }); h.ipc['uyandirma-tetik'](ben, "YouTube'u aç"); assert.equal(duyulan, "YouTube'u aç"); await is('rehber'); assert.deepEqual(iz.at(-1), ['birak']);
  const pre = src('preload.js'); const liste = (ad) => pre.match(new RegExp(`const ${ad} = new Set\\(\\[([^\\]]*)\\]`))[1]; assert.ok(liste('INVOKE').includes("'sesli-islem'") && liste('RECEIVE').includes("'sesli-komut'") && !liste('SEND').includes('sesli-komut')); assert.match(src('index.js'), /safeHandle\('sesli-islem', anaPencereden\(/);
});

/* ================= 7) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML, eval, ağ ve soket yok; betik en son yüklenir; canlı cevap yolunda ek iş yok; bağımlılıklar ve CSP sabit', () => {
  const k = src('renderer/sesli_komut.js'); assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|fetch\(|WebSocket|https?:|geminiRequest|geminiGenerate|llm-start/.test(k)); const s = src('index.html'); assert.ok(!/\son[a-z]+="/.test(s.slice(s.indexOf('<body')))); const l = [...s.matchAll(/<script src="(renderer\/[^"]+)"/g)].map((m) => m[1]); assert.equal(l.at(-1), 'renderer/sesli_komut.js');
  const app = src('renderer/app.js'); const govde = (ad) => { const i = app.indexOf(`function ${ad}(`); return app.slice(i, app.indexOf('\n}\n', i)); }; assert.equal(app.split('sesliKomutAyir').length - 1, 2, 'tek kanca'); assert.match(govde('handleSocketMessage'), /sesliKomutAyir/); for (const ad of ['handleInterviewerResult', 'handleCandidateResult', 'triggerNow', 'generateAnswer', 'geminiRequest']) assert.ok(govde(ad).length > 200 && !/sesliKomut|SESLI_KOMUT/.test(govde(ad)), ad); const g = govde('handleSocketMessage'); assert.ok(g.indexOf('sesliKomutAyir') < g.indexOf('handleInterviewerResult(') && g.indexOf('sesliKomutAyir') < g.indexOf('handleCandidateResult('));
  const h = canli({ seed: { uyandirma: true } }); const ayir = h.run('window.sesliKomutAyir'); const t0 = process.hrtime.bigint(); for (let i = 0; i < 20000; i++) ayir('candidate', { is_final: false }, 'KDV iadesinde önce mizanı kontrol ederim, sonra indirim listesini hazırlarım.'); const us = Number(process.hrtime.bigint() - t0) / 1e3 / 20000; assert.ok(us < 100, `ileti başına ${us.toFixed(1)} µs`);
  const p = JSON.parse(src('package.json')); assert.deepEqual([Object.keys(p.dependencies), Object.keys(p.optionalDependencies)], [['electron-updater', 'exceljs'], ['sherpa-onnx-node']]); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/); assert.match(s, /http-equiv="Content-Security-Policy"\s+content="default-src 'none'; script-src 'self' blob:; /);
});

test('Söz ayırma: "Hey Copilot" öncesi ve sonrası doğru bölünür, benzer sözler komut sayılmaz', () => {
  assert.deepEqual(UY.ayir('KDV nedir? Hey Copilot, hızı yavaşa al.'), { once: 'KDV nedir?', sonra: 'hızı yavaşa al.' }); assert.deepEqual(UY.ayir('hey kopaylıt göz temasını aç'), { once: '', sonra: 'göz temasını aç' }); assert.deepEqual(UY.ayir('Hey Copilot'), { once: '', sonra: '' }); for (const s of ['copilot kullanıyorum', 'hey kopyala', 'heyecanlı copilot', '', null]) assert.equal(UY.ayir(s), null, String(s));
});
