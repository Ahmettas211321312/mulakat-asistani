'use strict';
/* ============================================================
 * Copilot PRO — "Hey Copilot" nöbeti (Sherpa-ONNX Keyword Spotting, ana süreç tarafı)
 * Tamamen yereldir: anahtar, ağ ve ücret yok; ses hiçbir yere yazılmaz.
 * Motor ayrı bir Electron yardımcı sürecinde çalışır (main/uyandirma_surec.js). Nedeni denenerek görüldü: uyumsuz model ya da keywords.txt
 * ile sherpa-onnx'in yerel kodu içinde bulunduğu süreci kapatıyor, model yüklemesi de yarım saniye sürüyor. Uygulama ikisinden de etkilenmez.
 * Dinle açıkken ve ayar kapalıyken bu süreç yoktur.
 * d: { fork(betik), uyandi() → açıldı mı, bildir(olay), kok?, paketli?, bul?(ad) }
 * ============================================================ */
const fs = require('fs');
const path = require('path');

const KLASOR = path.join('assets', 'wake', 'sherpa-kws');
const DOSYA = {
  encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  tokens: 'tokens.txt',
  keywords: 'keywords.txt'
};
const ETIKET = 'HEY_COPILOT';
// İlk satır "HEY COPILOT" sözünün modelin kendi bpe.model dosyasıyla bölünmüş hâlidir. Diğerleri aynı sözün, modelin İngilizce ve Türkçe
// aksanda duyduğu yazımlarıdır (201 sentetik söyleyişte Orta ayarla yakalama %84'ten %91'e çıktı).
const SOZLER = [
  '▁HE Y ▁CO P IL O T',
  '▁HE Y ▁CO - P IL O T',
  '▁HE Y ▁CO P Y LE T',
  '▁HE Y ▁CO PE ▁IS LE T',
  '▁HA Y CO P IL O T',
  '▁HA Y CO P Y LO T'
];
// Skor sözün yolunu öne çıkarır, eşik son kararı verir: eşik düştükçe daha kolay uyanır
const HASSASIYET = {
  dusuk: { keywordsScore: 1.25, keywordsThreshold: 0.3 },
  orta: { keywordsScore: 1.5, keywordsThreshold: 0.2 },
  yuksek: { keywordsScore: 2, keywordsThreshold: 0.12 }
};
const TEKRAR_MS = 2500;    // aynı uyanma bu süre içinde ikinci kez sayılmaz
const HAZIR_MS = 20000;
const COKME_SINIRI = 3;    // 10 dakikada bu kadar kapanırsa yeniden denenmez

const satirlar = (metin) => String(metin).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
// tokens.txt satırı "parça kimlik" biçimindedir
const parcalar = (tokens) => new Set(satirlar(tokens).map((x) => x.replace(/\s+\d+$/, '')));

// keywords.txt metnini üretir; tek parça bile tokens.txt içinde yoksa hata verir
function sozMetni(tokens) {
  const metin = `${SOZLER.map((s) => `${s} @${ETIKET}`).join('\n')}\n`;
  const hata = sozHatasi(metin, tokens);
  if (hata) throw new Error(hata);
  return metin;
}
function sozHatasi(metin, tokens) {
  const p = parcalar(tokens);
  const l = satirlar(metin);
  if (!l.length) return 'keywords.txt boş.';
  for (const s of l) {
    const m = /^(.+) @(\S+)$/.exec(s);
    if (!m || m[2] !== ETIKET) return `keywords.txt satırı geçersiz: ${s}`;
    const yok = m[1].split(' ').find((x) => !p.has(x));
    if (yok !== undefined) return `keywords.txt modelle uyumsuz: "${yok}" tokens.txt içinde yok.`;
  }
  return l[0].split(' @')[0].replace(/ /g, '').replace(/▁/g, ' ').trim() === 'HEY COPILOT' ? '' : 'keywords.txt ilk satırı "HEY COPILOT" olmalı.';
}

// Kurulu sürümde model app.asar dışındadır (package.json → build.asarUnpack)
const modelKlasoru = (kok) => path.join(kok, KLASOR).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
const yol = (kok, ad) => path.join(modelKlasoru(kok), DOSYA[ad]);

function motorAyari(kok, hassasiyet) {
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: yol(kok, 'encoder'), decoder: yol(kok, 'decoder'), joiner: yol(kok, 'joiner') }, tokens: yol(kok, 'tokens'), numThreads: 1, provider: 'cpu', debug: 0 },
    maxActivePaths: 32, // varsayılan 4 ile söz birçok aksanda aramadan düşüyor; işlemci yükünü değiştirmiyor
    numTrailingBlanks: 1,
    keywordsFile: yol(kok, 'keywords'),
    ...HASSASIYET[hassasiyet]
  };
}

function olustur({ fork, uyandi, bildir = () => {}, kok = path.join(__dirname, '..'), paketli = false, bul = require.resolve }) {
  let surec = null;        // { p, hassasiyet, hazir }
  let nobette = false;     // yalnız bu sırada gelen ses motora iletilir
  let son = -Infinity;
  let cokmeler = [];
  // Hazırlık sırasındaki çökme ve yanıtsız kalma da sayılır: 10 dakikada COKME_SINIRI'na kadar yeniden denenir
  const coktu = () => { cokmeler = [...cokmeler.filter((t) => Date.now() - t < 600000), Date.now()]; return cokmeler.length < COKME_SINIRI; };

  const cozum = (komut) => (paketli ? `Projede ${komut} ve npm run dist çalıştırıp yeniden kur.` : `Proje klasöründe ${komut} çalıştır.`);
  // '' ya da Ayarlar'da gösterilecek tek satır
  function eksik() {
    try { bul('sherpa-onnx-node'); } catch { return `Ses motoru kurulu değil. ${cozum('npm install')}`; }
    if (Object.keys(DOSYA).some((ad) => !fs.existsSync(yol(kok, ad)))) return `Uyandırma modeli yok. ${cozum('npm run wake:indir')}`;
    let hata;
    try { hata = sozHatasi(fs.readFileSync(yol(kok, 'keywords'), 'utf8'), fs.readFileSync(yol(kok, 'tokens'), 'utf8')); } catch { hata = 'okunamadı'; }
    return hata && `Uyandırma modeli bozuk. ${cozum('npm run wake:indir')}`; // uyumsuz keywords.txt motor sürecini kapatır
  }

  function baslat(hassasiyet) {
    const p = fork(path.join(__dirname, 'uyandirma_surec.js'));
    const bu = surec = { p, hassasiyet, hazir: null, yeniden: false };
    bu.hazir = new Promise((coz) => {
      const sure = setTimeout(() => { if (surec === bu) { dur(); bu.yeniden = coktu(); } coz('Uyandırma motoru yanıt vermedi.'); }, HAZIR_MS);
      const bitti = (hata) => { clearTimeout(sure); coz(hata); };
      p.on('message', (m) => {
        if (surec !== bu || !m) return;
        if (m.t === 'hazir') bitti('');
        else if (m.t === 'uyandi' && nobette) tetikle();
      });
      p.on('error', () => {}); // ardından 'exit' gelir
      p.on('exit', () => {
        if (surec !== bu) return bitti(''); // bilerek kapatıldı
        surec = null;
        const calisiyordu = nobette;
        nobette = false;
        bu.yeniden = coktu();
        bitti(`Uyandırma motoru açılamadı. ${cozum('npm install ve npm run wake:indir')}`); // hazırlanırken çöktüyse basla() bunu "yeniden" ile döndürür
        if (calisiyordu) bildir({ hata: 'Uyandırma motoru kapandı.', yeniden: bu.yeniden });
      });
    });
    p.postMessage({ t: 'kur', ayar: motorAyari(kok, hassasiyet) });
  }

  async function basla(istenen) {
    const hassasiyet = Object.hasOwn(HASSASIYET, istenen) ? istenen : 'orta';
    nobette = false;
    const mesaj = eksik();
    if (mesaj) { dur(); return { durum: 'eksik', mesaj }; }
    if (surec && surec.hassasiyet !== hassasiyet) dur();
    if (surec) surec.p.postMessage({ t: 'yeni' }); // önceki nöbetten kalan ses değerlendirilmez
    else {
      try { baslat(hassasiyet); } catch { surec = null; return { durum: 'hata', mesaj: 'Uyandırma motoru başlatılamadı.' }; }
    }
    const bu = surec;
    const hata = await bu.hazir;
    if (hata) return { durum: 'hata', mesaj: hata, yeniden: bu.yeniden };
    if (surec !== bu) return { durum: 'kapali', mesaj: '' };
    nobette = true;
    return { durum: 'nobet', mesaj: '' };
  }

  // Tek tetikleme noktası: nöbetteki motor ve Dinle açıkken aday kanalı (soz: aynı nefeste söylenen, başında "Windows" olan söz; kapsamı rehber denetler)
  function tetikle(soz = '') {
    const t = Date.now();
    if (t - son < TEKRAR_MS || !uyandi(soz)) return false; // uyandi: rehber açılamadıysa ya da iş üstündeyse false, nöbet sürer
    son = t;
    nobette = false; // arayüz, rehber işini bitirince nöbeti yeniden başlatır
    return true;
  }

  function ses(kare) {
    if (nobette && kare instanceof Float32Array && kare.length && kare.length <= 16000) surec.p.postMessage({ t: 'ses', kare });
  }

  function dur() {
    nobette = false;
    const s = surec;
    surec = null;
    if (s) s.p.kill();
  }

  return { eksik, basla, ses, tetikle, dur, calisiyor: () => !!surec, nobette: () => nobette };
}

module.exports = { olustur, sozMetni, sozHatasi, motorAyari, modelKlasoru, KLASOR, DOSYA, HASSASIYET, TEKRAR_MS, ETIKET };
