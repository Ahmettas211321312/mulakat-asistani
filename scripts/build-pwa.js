#!/usr/bin/env node
/* ============================================================
 * npm run build:pwa → dist-pwa/ (statik, HTTPS'e konmaya hazır mobil sürüm)
 * - Harici paket yok; renderer/ dosyaları BİREBİR kopyalanır (çatallama yok), sıra index.html'den okunur
 * - Masaüstü index.html'i değişmez; PWA eklemeleri yalnızca çıktıya yazılır
 * - Service worker sürümü içerik özetidir: tek bayt değişse telefon yeni kabuğu indirir
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const ICONS = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
const SECRET_RE = /AIza[0-9A-Za-z_-]{30,}|\b[0-9a-f]{40}\b/; // Gemini / Deepgram anahtar biçimi

function replaceOnce(text, find, replacement, what) {
  if (text.split(find).length !== 2) throw new Error(`index.html beklenen yapıda değil: ${what}`);
  return text.replace(find, () => replacement);
}

// index.html'deki bütün betikler, sırayla. <template class="tembel"> içindekiler tarayıcıda ilk kullanımda yüklenir (renderer/tembel.js);
// burada onlar da listeye girer: dosyaları kopyalanır ve service worker kabuğuna eklenir, çevrimdışıyken de açılırlar
function scriptList(html) {
  const body = html.replace(/<!--[\s\S]*?-->/g, '');
  const list = [];
  for (const m of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const src = (m[1].match(/\bsrc="([^"]+)"/) || [])[1];
    if (!src || m[2].trim()) throw new Error('index.html içinde satır içi betik var (CSP ihlali).');
    if (!/^renderer\/[\w.-]+\.js$/.test(src)) throw new Error(`Beklenmeyen betik yolu: ${src}`);
    list.push(src);
  }
  if (!list.length) throw new Error('index.html içinde betik bulunamadı.');
  return list;
}

function pwaHtml(html, version) {
  const scripts = scriptList(html);
  if (/<[^>]+\son[a-z]+\s*=/i.test(html.replace(/<style>[\s\S]*?<\/style>/g, ''))) throw new Error('index.html içinde satır içi olay işleyici var.');
  let out = replaceOnce(html, "form-action 'none'\">", "form-action 'none'; manifest-src 'self'\">", 'CSP satırı');
  // Masaüstünde Gist isteğini ana süreç yapar; telefonda sayfa yapar, bu yüzden adres yalnız PWA satırına eklenir
  out = replaceOnce(out, 'wss://api.deepgram.com;', 'wss://api.deepgram.com https://api.github.com;', 'CSP connect-src');
  out = replaceOnce(out, '<meta charset="UTF-8">', [
    '<meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">',
    '  <meta name="theme-color" content="#121216">',
    '  <meta name="color-scheme" content="dark">',
    '  <meta name="mobile-web-app-capable" content="yes">',
    '  <meta name="robots" content="noindex, nofollow, noarchive">',
    '  <meta name="referrer" content="no-referrer">',
    `  <meta name="application-version" content="${version}">`,
    '  <title>Copilot PRO</title>'
  ].join('\n'), 'charset satırı');
  out = replaceOnce(out, '</style>\n</head>', [
    '</style>',
    '  <link rel="manifest" href="manifest.webmanifest">',
    '  <link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">',
    '  <link rel="apple-touch-icon" href="icons/icon-192.png">',
    '  <link rel="stylesheet" href="pwa/mobil.css">',
    '</head>'
  ].join('\n'), 'head kapanışı');
  out = replaceOnce(out, `<script src="${scripts[0]}"></script>`, `<script src="pwa/kopru.js"></script>\n  <script src="${scripts[0]}"></script>`, 'ilk betik');
  const last = `<script src="${scripts[scripts.length - 1]}"></script>`;
  return replaceOnce(out, last, `${last}\n  <script src="pwa/mobil.js"></script>`, 'son betik');
}

// Yalnızca boş, yok ya da önceki PWA çıktısı olan klasörü temizler (yanlış --out proje silmesin)
function prepareOut(out) {
  if (fs.existsSync(out)) {
    const items = fs.readdirSync(out);
    if (items.length && !(items.includes('sw.js') && items.includes('manifest.webmanifest'))) {
      throw new Error(`Çıktı klasörü dolu ve önceki bir PWA çıktısı değil: ${out}`);
    }
    items.forEach((f) => fs.rmSync(path.join(out, f), { recursive: true, force: true }));
  }
  fs.mkdirSync(out, { recursive: true });
}

function build({ root = ROOT, out = path.join(root, 'dist-pwa') } = {}) {
  const read = (rel) => {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) throw new Error(`Eksik dosya: ${rel}`);
    return fs.readFileSync(f);
  };
  const version = String(JSON.parse(read('package.json')).version || '0.0.0').replace(/[^\w.-]/g, '');
  const html = read('index.html').toString('utf8').replace(/\r\n/g, '\n');
  const manifest = read('pwa/manifest.webmanifest');
  JSON.parse(manifest);

  const files = new Map(); // çıktı yolu → içerik
  files.set('index.html', Buffer.from(pwaHtml(html, version)));
  scriptList(html).forEach((s) => files.set(s, read(s)));
  ['pwa/kopru.js', 'pwa/mobil.js', 'pwa/mobil.css'].forEach((f) => files.set(f, read(f)));
  files.set('manifest.webmanifest', manifest);
  ICONS.forEach((i) => files.set(`icons/${i}`, read(`pwa/icons/${i}`)));

  // Excel bileşeni (yalnız .xlsx indir/oku tıklanınca yüklenir). npm install yapılmadıysa PWA yine üretilir, CSV çalışır
  const vendor = 'node_modules/exceljs/dist/exceljs.min.js';
  const excel = fs.existsSync(path.join(root, vendor));
  if (excel) files.set('vendor/exceljs.min.js', read(vendor));

  for (const [f, buf] of files) {
    if (!f.endsWith('.png') && !f.startsWith('vendor/') && SECRET_RE.test(buf.toString('utf8'))) throw new Error(`Çıktıda API anahtarına benzeyen metin var: ${f}`);
  }

  const hash = crypto.createHash('sha256');
  for (const [f, buf] of files) hash.update(f).update('\0').update(buf).update('\0');
  const swSrc = read('pwa/sw.js').toString('utf8');
  const surum = `${version}-${hash.update(swSrc).digest('hex').slice(0, 12)}`;
  const shell = [...files.keys()].map((f) => (f === 'index.html' ? './' : `./${f}`));
  let sw = replaceOnce(swSrc, "'__SURUM__'", JSON.stringify(surum), 'sw.js SURUM');
  sw = replaceOnce(sw, "['__KABUK__']", JSON.stringify(shell, null, 2), 'sw.js KABUK');
  files.set('sw.js', Buffer.from(sw));

  prepareOut(out);
  let bytes = 0;
  for (const [f, buf] of files) {
    const dst = path.join(out, f);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, buf);
    bytes += buf.length;
  }
  return { out, surum, files: [...files.keys()], shell, bytes, excel };
}

if (require.main === module) {
  try {
    const r = build();
    console.log(`PWA hazır: ${path.relative(process.cwd(), r.out) || r.out}  (${r.files.length} dosya, ${Math.round(r.bytes / 1024)} KB, sürüm ${r.surum})`);
    if (!r.excel) console.warn('UYARI: exceljs bulunamadı; mobilde .xlsx indirme çalışmaz (önce "npm install").');
    console.log('Bu klasörün İÇİNDEKİLERİ https:// adresli bir statik barındırmaya yükle; telefonda Chrome → ⋮ → Ana ekrana ekle.');
  } catch (err) {
    console.error(`build:pwa başarısız: ${err.message}`);
    process.exitCode = 1;
  }
}

module.exports = { build, pwaHtml, scriptList };
