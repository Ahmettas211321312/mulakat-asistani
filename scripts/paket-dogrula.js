#!/usr/bin/env node
/* ============================================================
 * npm run dist:dogrula → dist/ içindeki kurulum çıktısını denetler (hiçbir şey yayınlamaz, kaynak dosyalara dokunmaz)
 *  1) dist/win-unpacked/resources/app.asar içindeki her uygulama dosyası proje klasöründekiyle bayt bayt aynı mı?
 *     (package.json hariç: electron-builder onu sadeleştirir; yalnız sürüm ve giriş dosyası karşılaştırılır.) Eksik ya da eski dosya varsa durur.
 *     asarUnpack ile app.asar.unpacked içine açılan dosyalar (uyandırma modeli, win_helper.ps1) oradan okunup aynı biçimde karşılaştırılır.
 *  2) latest.yml'deki Setup .exe gerçekten var mı, boyutu ve SHA-512 özeti tutuyor mu?
 *  3) --yayin: dosyaları güncelleyicinin beklediği adlarla (boşluk yerine tire) dist/yayin/ klasörüne kopyalar; GitHub Release'e bunlar yüklenir
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KOK = path.join(__dirname, '..');
const oku = (dosya, ad) => { const m = fs.readFileSync(dosya, 'utf8').match(new RegExp(`^${ad}:\\s*(.+)$`, 'm')); return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : ''; };

// asar: { listPackage(dosya) → ['/index.js', ...], extractFile(dosya, 'index.js') → Buffer } (@electron/asar)
// Paketteki dosyanın içeriği. İki Windows ayrıntısı:
//  • asarUnpack ile dışarı açılan dosyalar (ör. assets/wake/**) arşivin içinde değil, yanındaki app.asar.unpacked klasöründedir: oradan okunur
//  • @electron/asar iç içe klasörleri işletim sisteminin ayracıyla arar: "assets/wake/x" Windows'ta "assets\wake\x" diye sorulmazsa "not found" döner
function paketDosyasi({ asarDosya, asar, ad, ayrac = path.sep }) {
  const acik = path.join(`${asarDosya}.unpacked`, ...ad.split('/'));
  if (fs.existsSync(acik)) return fs.readFileSync(acik);
  return asar.extractFile(asarDosya, ad.split('/').join(ayrac));
}

function asarDenetle({ kok = KOK, asarDosya, asar, ayrac = path.sep }) {
  if (!fs.existsSync(asarDosya)) throw new Error(`app.asar yok: ${asarDosya} (önce "npm run dist").`);
  if (typeof asar.uncache === 'function') asar.uncache(asarDosya); // aynı süreçte yeniden derlenen paketin eski başlığı okunmasın
  const paket = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8'));
  const icerik = asar.listPackage(asarDosya).map((x) => x.replace(/\\/g, '/').replace(/^\//, '')).filter((x) => x && !x.startsWith('node_modules/'));
  const dosyalar = icerik.filter((x) => { try { return fs.statSync(path.join(kok, x)).isFile(); } catch { return /\.(?:js|html|ps1|json|txt|onnx)$/.test(x); } });
  const farkli = []; const eksik = [];
  // Proje klasöründe olup pakete girmesi gereken betikler: index.html'deki bütün <script src> ve tembel yüklenenler
  const html = fs.readFileSync(path.join(kok, 'index.html'), 'utf8'); const beklenen = new Set(['index.js', 'preload.js', 'index.html', ...[...html.matchAll(/<script src="(renderer\/[^"]+)"/g)].map((m) => m[1])]);
  try { fs.readdirSync(path.join(kok, 'renderer')).filter((f) => f.endsWith('.js')).forEach((f) => beklenen.add(`renderer/${f}`)); } catch { /* yoksay */ }
  // Ana süreç modülleri de: ikinci ekran, telefona sunduğu sayfa betiklerini çalışırken bu klasörden okur (main/ikinci_ekran*.js)
  try { fs.readdirSync(path.join(kok, 'main')).filter((f) => f.endsWith('.js')).forEach((f) => beklenen.add(`main/${f}`)); } catch { /* yoksay */ }
  for (const f of beklenen) if (!icerik.includes(f)) eksik.push(f);
  for (const f of dosyalar) {
    if (f === 'package.json') { const p = JSON.parse(paketDosyasi({ asarDosya, asar, ad: f, ayrac }).toString('utf8')); if (p.version !== paket.version || p.main !== paket.main) farkli.push(f); continue; }
    const yerel = path.join(kok, f); if (!fs.existsSync(yerel)) { farkli.push(`${f} (projede yok)`); continue; }
    const a = paketDosyasi({ asarDosya, asar, ad: f, ayrac }); const b = fs.readFileSync(yerel); if (!a.equals(b) && a.toString('utf8').replace(/\r\n/g, '\n') !== b.toString('utf8').replace(/\r\n/g, '\n')) farkli.push(f);
  }
  if (eksik.length || farkli.length) throw new Error(`Kurulum paketi güncel değil. ${eksik.length ? `Pakette yok: ${eksik.join(', ')}. ` : ''}${farkli.length ? `Kaynaktan farklı: ${farkli.join(', ')}.` : ''} "npm run dist" ile yeniden derle.`);
  return { surum: paket.version, dosya: dosyalar.length };
}

function kurulumDenetle(dist) {
  const yml = path.join(dist, 'latest.yml'); if (!fs.existsSync(yml)) throw new Error('dist/latest.yml yok (önce "npm run dist").');
  const hedef = oku(yml, 'path'); const surum = oku(yml, 'version'); const ozet = oku(yml, 'sha512'); if (!/^[\w.-]+\.exe$/.test(hedef) || !surum) throw new Error('latest.yml okunamadı.');
  const exe = fs.readdirSync(dist).find((f) => f.endsWith('.exe') && !f.includes('__uninstaller') && f.replace(/ /g, '-') === hedef); if (!exe) throw new Error(`Setup .exe bulunamadı: ${hedef}`);
  const veri = fs.readFileSync(path.join(dist, exe)); if (crypto.createHash('sha512').update(veri).digest('base64') !== ozet) throw new Error('Setup .exe ile latest.yml özeti tutmuyor: dosya derlemeden sonra değişmiş.');
  return { exe, hedef, surum, boyut: veri.length };
}

// Güncelleyici latest.yml'deki "path" adını arar; GitHub ise yüklenen dosya adındaki boşluğu noktaya çevirir. Bu yüzden adlar önceden düzeltilir
function yayinHazirla(dist, k) {
  const out = path.join(dist, 'yayin'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(path.join(dist, k.exe), path.join(out, k.hedef)); fs.copyFileSync(path.join(dist, 'latest.yml'), path.join(out, 'latest.yml'));
  const harita = path.join(dist, `${k.exe}.blockmap`); if (fs.existsSync(harita)) fs.copyFileSync(harita, path.join(out, `${k.hedef}.blockmap`));
  return fs.readdirSync(out).sort();
}

if (require.main === module) {
  try {
    const dist = path.join(KOK, 'dist'); const a = asarDenetle({ asarDosya: path.join(dist, 'win-unpacked', 'resources', 'app.asar'), asar: require('@electron/asar') }); const k = kurulumDenetle(dist);
    console.log(`Kurulum güncel: ${a.dosya} dosya kaynakla aynı (sürüm ${a.surum}).`); console.log(`Setup: ${path.join(dist, k.exe)}  (${(k.boyut / 1048576).toFixed(1)} MB, SHA-512 latest.yml ile aynı)`);
    if (process.argv.includes('--yayin')) console.log(`Yayın dosyaları: dist/yayin/ → ${yayinHazirla(dist, k).join(', ')}`);
  } catch (err) { console.error(`dist:dogrula başarısız: ${err.message}`); process.exitCode = 1; }
}

module.exports = { asarDenetle, kurulumDenetle, yayinHazirla, paketDosyasi };
