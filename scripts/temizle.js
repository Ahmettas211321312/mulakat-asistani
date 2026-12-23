#!/usr/bin/env node
/* ============================================================
 * Copilot PRO — Proje içi güvenli temizlik
 *   npm run temizle            → listeyi ve boyutları gösterir, "e" yazılırsa siler
 *   npm run temizle -- --liste → yalnız gösterir
 *   npm run temizle -- --evet  → sormadan siler
 * Yalnız aşağıdaki sabit kalıplar silinir: dist/ içindeki eski kurulumlar ve derleme artıkları, dist-pwa/, *.bak / *.tmp, test/eval-sonuc-*.json
 * Korunur: en yeni kurulum dosyası, latest.yml, kaynak kod, .git, node_modules ve proje klasörü dışındaki HER ŞEY.
 * Kısayol/bağlantı (symlink, junction) izlenmez ve silinmez.
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ATLA = new Set(['.git', 'node_modules', 'dist', 'dist-pwa']);
const GECICI = /(\.bak|\.bak_[^\\/]*|\.tmp)$/i;
const KURULUM = /^(.+ Setup )(\d+)\.(\d+)\.(\d+)(\.exe)(\.blockmap)?$/;

function boyut(p) {
  const s = fs.lstatSync(p);
  if (!s.isDirectory()) return s.size;
  return fs.readdirSync(p).reduce((t, x) => t + boyut(path.join(p, x)), 0);
}
function say(p) { const s = fs.lstatSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((t, x) => t + say(path.join(p, x)), 0) : 1; }

function bul(kok) {
  const pk = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8'));
  if (pk.name !== 'mulakat-asistani') throw new Error('Bu klasör Copilot PRO projesi değil; temizlik yapılmadı.');
  const out = []; const ekle = (g, neden) => { const p = path.join(kok, g); let s; try { s = fs.lstatSync(p); } catch { return; } if (s.isSymbolicLink()) return; out.push({ yol: g, neden, bayt: boyut(p), dosya: say(p) }); };
  const dist = path.join(kok, 'dist'); let l = []; try { if (!fs.lstatSync(dist).isSymbolicLink()) l = fs.readdirSync(dist); } catch { /* dist yok */ }
  const kur = l.map((ad) => ({ ad, m: ad.match(KURULUM) })).filter((x) => x.m).map((x) => ({ ad: x.ad, v: [x.m[2], x.m[3], x.m[4]].map(Number) }));
  const kars = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; const exe = kur.filter((x) => x.ad.endsWith('.exe')); const yeni = exe.map((x) => x.v).sort(kars).pop();
  if (yeni) kur.filter((x) => kars(x.v, yeni) < 0).forEach((x) => ekle(path.join('dist', x.ad), `eski kurulum (en yeni: ${yeni.join('.')})`));
  l.filter((x) => /^(win-unpacked|linux-unpacked|\.icon-ico|builder-debug\.yml|builder-effective-config\.yaml)$/.test(x)).forEach((x) => ekle(path.join('dist', x), 'derleme artığı (npm run dist yeniden üretir)'));
  ekle('dist-pwa', 'PWA çıktısı (npm run build:pwa yeniden üretir)');
  const gez = (d) => fs.readdirSync(path.join(kok, d), { withFileTypes: true }).forEach((x) => { const g = path.join(d, x.name); if (x.isSymbolicLink()) return; if (x.isDirectory()) { if (!ATLA.has(x.name)) gez(g); } else if (GECICI.test(x.name)) ekle(g, 'yedek/geçici dosya'); else if (d === 'test' && /^eval-sonuc-.*\.json$/.test(x.name)) ekle(g, 'eski kalite testi çıktısı'); });
  gez('');
  return out;
}
// Silmeden hemen önce gerçek yol yeniden denetlenir: proje kökünün dışına çıkan hiçbir yol silinmez
function sil(kok, liste) {
  const gercek = fs.realpathSync(kok); const sonuc = { silinen: [], hata: [] };
  liste.forEach((x) => {
    const p = path.join(gercek, x.yol);
    try {
      const ust = fs.realpathSync(path.dirname(p)); const r = path.relative(gercek, path.join(ust, path.basename(p)));
      if (!r || r.startsWith('..') || path.isAbsolute(r) || fs.lstatSync(p).isSymbolicLink()) throw new Error('proje klasörü dışında; atlandı');
      fs.rmSync(p, { recursive: true, force: false, maxRetries: 3, retryDelay: 200 }); sonuc.silinen.push(x);
    } catch (e) { sonuc.hata.push({ yol: x.yol, mesaj: e.code === 'EBUSY' || e.code === 'EPERM' ? 'kullanımda; Copilot PRO açıksa kapatıp yeniden çalıştır' : e.message }); }
  });
  return sonuc;
}
const MB = (b) => `${(b / 1048576).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
const toplam = (l) => l.reduce((t, x) => t + x.bayt, 0);

async function main() {
  const kok = path.join(__dirname, '..'); const l = bul(kok);
  if (!l.length) { console.log('Temizlenecek dosya yok.'); return; }
  l.forEach((x) => console.log(`  ${MB(x.bayt).padStart(10)}  ${x.yol}${x.dosya > 1 ? ` (${x.dosya} dosya)` : ''} — ${x.neden}`)); console.log(`  ${MB(toplam(l)).padStart(10)}  TOPLAM`);
  if (process.argv.includes('--liste')) return;
  if (!process.argv.includes('--evet')) {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const c = await new Promise((r) => { rl.question('\nBunlar kalıcı olarak silinsin mi? (e/h) ', r); rl.on('close', () => r('')); }); rl.close();
    if (!/^e(vet)?$/i.test(String(c).trim())) { console.log('Hiçbir şey silinmedi.'); return; }
  }
  const s = sil(kok, l); console.log(`\nSilindi: ${s.silinen.length} öğe, kazanılan alan ${MB(toplam(s.silinen))}.`); s.hata.forEach((x) => console.log(`  Silinemedi: ${x.yol} — ${x.mesaj}`)); if (s.hata.length) process.exitCode = 1;
}
module.exports = { bul, sil };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
