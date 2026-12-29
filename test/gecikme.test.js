'use strict';
// Gecikme eğilimi: canlı cevap sürelerinin gün gün özeti (renderer/gecikme.js). Ağ, model ve gerçek pencere yoktur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sayfaAc } = require('./sahte_sayfa');
const G = require('../renderer/gecikme');
const VERI = require('../renderer/veri');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');
const GUN = 86400000; const T = new Date(2026, 11, 29, 10, 0, 0).getTime(); // yerel saatle 29.12.2026 10:00
const k = (first, ek = {}) => ({ ts: T, first, stt: 400, modelTTFT: 300, ...ek });
const duz = (x) => JSON.parse(JSON.stringify(x));

test('Gecikme eğilimi: süreler 100 ms kovalara sayılır; medyan ve "10 cevaptan 9\'u" kova ortasıdır; hata ve ön-hazır ayrı sayılır', () => {
  let g = {};
  [700, 740, 780, 820, 860, 900, 940, 980, 1020, 1060, 1100, 1140].forEach((ms, i) => { g = G.ekle(g, k(ms, { ts: T - i * 60000, spec: i % 2 === 0 }), T); });
  g = G.ekle(g, { ts: T, failed: 'timeout', first: 99999 }, T);
  const [bugun] = G.ozet(g, { gun: 1, simdi: T });
  assert.deepEqual(bugun, { gun: '2026-12-29', n: 13, hata: 1, ilk: 950, ilkP90: 1200, stt: 450, model: 350, spec: 50 }, '12 başarılı cevabın 6\'sı ön-hazır; hatalı cevabın süresi sayılmaz');
  assert.deepEqual(Object.keys(g), ['2026-12-29']); assert.equal(g['2026-12-29'].ilk.reduce((a, b) => a + b, 0), 12);
  assert.deepEqual([G.yuzdelik([], 50), G.yuzdelik([0, 0, 3], 50), G.yuzdelik([1, 0, 0, 0, 1], 90), G.yuzdelik([5], 100)], [null, 250, 450, 50]);
  assert.deepEqual([G.yuzdelik([1, 0, 0, 0, 1], 90, true), G.yuzdelik([5], 90, true), G.yuzdelik([], 90, true)], [500, 100, null], 'üst sınır: "şunun altında" demek için');
  // Sınırlar: 5,9 sn üstü son kovaya; negatif, sonsuz ve metin sayılmaz; bozuk kayıt tabloyu bozmaz
  let u = G.ekle({}, k(45000), T); u = G.ekle(u, k(-5), T); u = G.ekle(u, k(Infinity), T); u = G.ekle(u, k('800'), T); u = G.ekle(u, null, T); u = G.ekle(u, 'bozuk', T);
  assert.deepEqual([u['2026-12-29'].n, u['2026-12-29'].ilk.length, u['2026-12-29'].ilk[59]], [4, 60, 1]);
  assert.deepEqual(G.ozet({}, { simdi: T }), []); assert.equal(G.toplam(null, { simdi: T }).n, 0);
});

test('Gecikme eğilimi: günler yerel güne göre ayrılır; 60 günden eskisi silinir; özet ve grafik yalnız verisi olan günleri gösterir', () => {
  let g = {};
  for (let i = 0; i < 70; i++) g = G.ekle(g, k(800 + i * 10, { ts: T - i * GUN }), T);
  assert.equal(Object.keys(g).length, 60, 'en çok 60 gün saklanır'); assert.ok(!Object.keys(g).includes(G.gunAnahtari(T - 65 * GUN)));
  const son14 = G.ozet(g, { gun: 14, simdi: T }); assert.equal(son14.length, 14); assert.deepEqual([son14[0].gun, son14.at(-1).gun], [G.gunAnahtari(T - 13 * GUN), '2026-12-29']);
  const gr = G.grafik(g, { gun: 14, simdi: T }); assert.equal(gr.tur, 'cizgi'); assert.equal(gr.etiketler.at(-1), '29.12'); assert.deepEqual(gr.seriler.map((s) => [s.ad, s.degerler.length]), [['Medyan', 14], ['10 cevaptan 9’u', 14], ['Ses algılama (STT)', 14]]);
  assert.ok(require('../renderer/grafik').dogrula(gr), 'grafik.js bu veriyi çizer'); assert.equal(G.grafik(G.ekle({}, k(800), T), { simdi: T }), null, 'tek günle eğilim çizilmez');
  // Gece yarısını geçen görüşme iki güne bölünür
  const gece = new Date(2026, 11, 29, 23, 59, 30).getTime(); let n = G.ekle({}, k(800, { ts: gece }), gece + 60000); n = G.ekle(n, k(900, { ts: gece + 60000 }), gece + 60000);
  assert.deepEqual(Object.keys(n).sort(), ['2026-12-29', '2026-12-30']);
  // Özet cümlesi
  assert.match(G.satir({}, T), /^Gecikme: henüz ölçüm yok/);
  let s = {}; for (let i = 0; i < 10; i++) s = G.ekle(s, k(900, { ts: T - (i % 3) * GUN, spec: true }), T); s = G.ekle(s, { ts: T, failed: 'error' }, T);
  assert.equal(G.satir(s, T), "İlk görünüm (medyan): bugün 950 ms (5 cevap) · son 7 gün 950 ms, 10 cevaptan 9'u 1,0 sn altında · ön-hazır %100 · 1 hata");
  assert.deepEqual([1050, 1150, 1250, 1350, 1450, 1550, 999, 1000].map(G.ms), ['1,1 sn', '1,2 sn', '1,3 sn', '1,4 sn', '1,5 sn', '1,6 sn', '999 ms', '1,0 sn'], 'her kova ayrı yazılır (kayan nokta yuvarlaması yok)'); assert.equal(G.ms(null), '–');
  // Dürüst sınırlar: 5,9 sn üstü ölçülmez; hepsi hatalıysa süre uydurulmaz
  let yavas = {}; for (const f of [800, 900, 7000, 45000]) yavas = G.ekle(yavas, k(f), T);
  assert.equal(G.satir(yavas, T), "İlk görünüm (medyan): bugün 950 ms (4 cevap) · son 7 gün 950 ms, 10 cevaptan en az 1'i 5,9 sn'den uzun · ön-hazır %0");
  let cokYavas = {}; for (const f of [9000, 12000]) cokYavas = G.ekle(cokYavas, k(f), T); assert.match(G.satir(cokYavas, T), /^İlk görünüm \(medyan\): bugün 5,9 sn üstü \(2 cevap\) · son 7 gün 5,9 sn üstü, 10 cevaptan en az 1'i 5,9 sn'den uzun/);
  assert.equal(G.satir(G.ekle(G.ekle({}, { ts: T, failed: 'timeout' }, T), { ts: T, failed: 'error' }, T), T), 'Gecikme: son 7 günde 2 cevabın hiçbiri tamamlanmadı (2 hata).');
});

test('Gecikme eğilimi: diske yalnız sayılar gider; şema yabancı alanı, metni ve taşan veriyi atar', () => {
  const kirli = { '2026-12-29': { n: 3, hata: 1, spec: 2, ilk: [1, 2, 'x', -4, 2.5, 9e9], stt: 'bozuk', model: [1], soru: 'gizli soru', model_adi: 'x' }, 'kötü-anahtar': { n: 1 }, '2026-12-28': 'bozuk', __proto__: { n: 1 } };
  const temiz = { '2026-12-29': { n: 3, hata: 1, spec: 2, ilk: [1, 2, 0, 0, 0, 0], stt: [], model: [1] } };
  assert.deepEqual(duz(G.temizle(kirli)), temiz); assert.deepEqual(duz(VERI.clean('gecikmeGunluk', kirli)), temiz, 'ana süreç ve arayüz aynı şemayı uygular');
  const cok = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [G.gunAnahtari(T - i * GUN), { n: 1, ilk: Array.from({ length: 200 }, () => 1) }]));
  const v = VERI.clean('gecikmeGunluk', cok); assert.equal(Object.keys(v).length, 60); assert.ok(Object.keys(v).includes('2026-12-29'), 'en yeni günler kalır'); assert.equal(v['2026-12-29'].ilk.length, 60);
  assert.deepEqual(VERI.clean('gecikmeGunluk', 'bozuk'), {});
  assert.ok(!/gecikmeGunluk/.test(src('renderer/yedek.js')), 'cihaza özgü ölçüm yedeğe ve başka cihaza taşınmaz');
});

test('Arayüz: her canlı cevabın süresi eğilime eklenir; Ayarlar özeti ve grafik güncellenir; "Geçmişi Sil" temizler; soru ve cevap kaydedilmez', () => {
  const h = sayfaAc();
  assert.match(h.el('gecikmeOzet').textContent, /^Gecikme: henüz ölçüm yok/); assert.equal(h.el('gecikmeSilBtn').disabled, true);
  h.run("recordLatency({ stt: 420, local: 12, modelTTFT: 380, first: 830, total: 2400, model: 'gizli-model-adi', spec: true, soru: 'gizli soru metni' })");
  h.run("recordLatency({ stt: 500, local: 10, modelTTFT: 600, first: 1130, total: 3000 }); recordLatency({ failed: 'timeout' })");
  const gunluk = h.db.gecikmeGunluk; const gun = Object.keys(gunluk); assert.equal(gun.length, 1);
  assert.deepEqual(Object.keys(gunluk[gun[0]]).sort(), ['hata', 'ilk', 'model', 'n', 'spec', 'stt']); assert.deepEqual([gunluk[gun[0]].n, gunluk[gun[0]].hata, gunluk[gun[0]].spec], [3, 1, 1]);
  assert.ok(!/gizli/.test(JSON.stringify(h.db.gecikmeGunluk)), 'model adı, soru ve cevap saklanmaz');
  assert.match(h.el('gecikmeOzet').textContent, /^İlk görünüm \(medyan\): bugün 850 ms \(3 cevap\) · son 7 gün 850 ms, 10 cevaptan 9'u 1,2 sn altında · ön-hazır %50 · 1 hata$/); assert.equal(h.el('gecikmeSilBtn').disabled, false);
  assert.equal(h.run('latencyLog.length'), 3, 'oturum panosu aynen çalışır');
  h.el('gecikmeSilBtn').click(); assert.deepEqual(duz(h.db.gecikmeGunluk), {}); assert.match(h.el('gecikmeOzet').textContent, /henüz ölçüm yok/); assert.match(h.toast(), /Gecikme geçmişi silindi/);
  // Önceki günlerin verisi varsa Ayarlar açılınca grafik çizilir; gecikme panosunda karşılaştırma satırı görünür
  const t = h.run('Date.now()'); const eski = {}; [0, 1, 2].forEach((i) => { eski[G.gunAnahtari(t - i * GUN)] = { n: 4, hata: 0, spec: 2, ilk: [0, 0, 0, 0, 0, 0, 0, 0, 4 - i, i], stt: [0, 0, 0, 0, 4], model: [0, 0, 0, 4] }; });
  const s = sayfaAc({ seed: { gecikmeGunluk: eski } }); s.el('settingsBtn').click(); s.ilerlet(50);
  assert.ok(s.el('gecikmeGrafik').querySelector('svg'), 'Ayarlar\'da eğilim grafiği'); assert.match(s.el('gecikmeOzet').textContent, /son 7 gün 850 ms/);
  s.el('settingsBtn').click(); s.el('latStatus').onclick(); s.ilerlet(50); assert.match(s.el('latGecmis').textContent, /Önceki günlerle karşılaştırma/); assert.ok(s.el('latGecmis').querySelector('svg'));
  // Dosya yüklenmese de gecikme panosu çalışır
  const y = sayfaAc(); y.run('window.gecikmeKaydi = undefined; recordLatency({ first: 500 })'); assert.equal(y.run('latencyLog.length'), 1); assert.equal(y.db.gecikmeGunluk, undefined);
});

test('Kırmızı çizgiler ve mevcut ön hazırlık: yeni dosyada innerHTML / ağ yok; spekülatif ön-cevap ayarı ve İngilizce köprü cümlesi değişmedi', () => {
  const g = src('renderer/gecikme.js'); assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function\(|document\.write|\bfetch\(|XMLHttpRequest|WebSocket|geminiRequest|geminiGenerateText|bridge\.invoke/.test(g));
  const html = src('index.html'); const s = (ad) => html.indexOf(`<script src="renderer/${ad}.js">`); assert.ok(s('ozellikler') < s('gecikme') && s('gecikme') > 0 && s('gecikme') < s('yedek'));
  for (const id of ['gecikmeOzet', 'gecikmeGrafik', 'gecikmeSilBtn', 'latGecmis']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /<input id="specChk" type="checkbox" checked> Spekülatif ön-cevap/, 'ön hazırlık ayarı yerinde ve varsayılan açık');
  const app = src('renderer/app.js'); assert.match(app, /specChk\.checked = store\.get\('speculative', true\) !== false;/); assert.match(app, /if \(KON && job\.isEn && job\.state === 'running' && !\/\\S\/\.test\(job\.text\)\) \{/, 'köprü cümlesi yalnız İngilizce cevapta');
  assert.match(src('renderer/ozellikler.js'), /if \(typeof window !== 'undefined' && typeof window\.gecikmeKaydi === 'function'\) window\.gecikmeKaydi\(latencyLog\[latencyLog\.length - 1\]\);/);
  assert.match(JSON.parse(src('package.json')).scripts.posttest, /node test\/gecikme\.test\.js/);
});
