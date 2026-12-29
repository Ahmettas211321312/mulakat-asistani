'use strict';
/* ============================================================
 * Telefonu ikinci ekran yapma: yerel ağ sunucusu (ana süreç, 29.12.2026).
 * Telefon kameranın yanına konur ve yalnız son cevabı gösterir; dinleme ve cevap üretimi bu bilgisayarda kalır.
 *
 * GÜVENLİK
 *  • Kullanıcı Ayarlar'dan açmadıkça bu dosya yüklenmez, port dinlenmez. Uygulama kapanınca ya da "Kapat" denince sunucu durur.
 *  • Adres her açılışta yenidir: rastgele 128 bitlik yol + rastgele port. Yolu bilmeyen her isteğe boş 404 döner.
 *  • İçerik uçtan uca şifrelidir (ChaCha20-Poly1305, main/ikinci_ekran_sifre.js; her ileti için rastgele nonce). 256 bitlik anahtar adresin "#" sonrasındadır:
 *    tarayıcı o bölümü ağa göndermez, anahtar yalnız karekodun içinde ve telefonun belleğinde durur. Aynı ağı dinleyen biri
 *    yolu görse de metni okuyamaz. (Sayfanın kendisi http ile gelir: ağdaki trafiği DEĞİŞTİREBİLEN birine karşı koruma yoktur.)
 *  • Yalnız okunur: telefon bilgisayara komut gönderemez; GET dışındaki her istek reddedilir. API anahtarı, geçmiş, profil gönderilmez;
 *    giden veri temizDurum() ile sınırlanır (son cevabın cümleleri, niyet etiketi, köprü ve kurtarma cümlesi).
 *
 * olustur({ kok, bildir, bagla }) → { ac(), kapat(), gonder(durum), durum() }
 * ============================================================ */
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const SIFRE = require('./ikinci_ekran_sifre.js');

const SINIR = Object.freeze({ cumle: 80, cumleBoy: 700, kisa: 240, istemci: 4, kalpMs: 15000, baglanti: 24 });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const SAYFA = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#000000">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<title>İkinci Ekran</title>
<link rel="stylesheet" href="s.css">
</head>
<body>
<div id="ust"><span id="rozet"></span><span id="baglanti" role="status">Bağlanıyor…</span></div>
<div id="uyari" hidden></div>
<div id="kutu"><div id="kart"><div id="kopru"></div><div id="cevap"></div></div><div id="bos">Soru bekleniyor… Ekranın kapanmaması için telefonun otomatik kilit süresini uzat.</div></div>
<div id="alt">
<button id="durBtn" type="button" aria-pressed="false">Duraklat</button>
<button id="hizBtn" type="button">Hız 1×</button>
<button id="kucukBtn" type="button" aria-label="Yazıyı küçült">A−</button>
<button id="buyukBtn" type="button" aria-label="Yazıyı büyüt">A+</button>
</div>
<script src="k.js"></script>
<script src="a.js"></script>
<script src="i.js"></script>
</body>
</html>
`;

const STIL = `:root { --boy: 24px; --satir: 33px; color-scheme: dark; }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
[hidden] { display: none !important; }
html, body { height: 100%; background: #000; color: #f2f3f5; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; overscroll-behavior: none; -webkit-text-size-adjust: 100%; }
body { display: flex; flex-direction: column; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
#ust { flex: 0 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 30px; padding: 6px 14px 2px; font-size: 13px; color: #9aa0ab; }
#rozet { color: #8fb7ff; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#baglanti { flex: 0 0 auto; } #baglanti.iyi { color: #5bcb8d; } #baglanti.hata { color: #f47f87; }
#uyari { flex: 0 0 auto; margin: 4px 12px; padding: 7px 11px; border-radius: 8px; background: #eef1f7; color: #15161b; font-size: 16px; font-weight: 600; }
#kutu { flex: 1 1 0; min-height: 0; max-height: var(--gorunen, none); margin: 4px 14px; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; }
#kutu::-webkit-scrollbar { display: none; width: 0; height: 0; }
.akis #kutu { --ust: 0px; --alt: 0px; -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ust), #000 calc(100% - var(--alt)), transparent 100%); mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ust), #000 calc(100% - var(--alt)), transparent 100%); }
.akis.yukari #kutu { --ust: 22px; } .akis.asagi #kutu { --alt: 26px; }
.akis #kart { will-change: transform; }
#kopru, .satir { font-size: var(--boy); line-height: var(--satir); overflow-wrap: break-word; }
#kopru { color: #8fb7ff; font-weight: 600; } #kopru:empty { display: none; }
.satir { color: #d5d9e1; } .satir.bas { color: #fff; font-weight: 600; }
#bos { padding: 18px 4px; font-size: 16px; line-height: 1.5; color: #7d8491; }
#alt { flex: 0 0 auto; display: flex; gap: 8px; padding: 6px 12px 10px; }
#alt button { flex: 1; min-height: 44px; border: 1px solid #2a2c34; border-radius: 10px; background: #18191e; color: #cfd3da; font: inherit; font-size: 15px; }
#alt button:disabled { opacity: 0.45; } #alt button:active { background: #2a2c34; }
#kucukBtn, #buyukBtn { flex: 0 0 56px; }
@media (orientation: landscape) and (max-height: 480px) { #ust { min-height: 22px; padding-top: 2px; } #alt { padding: 4px 12px 6px; } #alt button { min-height: 36px; } }
`;

/* ---------- Giden veri: yalnız bilinen alanlar, türü ve sınırıyla ---------- */
const met = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
function temizDurum(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const c = (Array.isArray(d.c) ? d.c : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, SINIR.cumle).map((x) => x.slice(0, SINIR.cumleBoy));
  const i = Array.isArray(d.i) && d.i.length === 2 && Number.isInteger(d.i[0]) && d.i[0] >= 0 && d.i[0] < c.length && Number.isFinite(d.i[1]) ? [d.i[0], Math.min(1, Math.max(0, d.i[1]))] : null;
  return { k: Number.isInteger(d.k) && d.k >= 0 ? d.k % 1e9 : 0, r: met(d.r, SINIR.kisa), b: met(d.b, SINIR.kisa), u: met(d.u, SINIR.kisa), c, i };
}

/* ---------- Şifreleme: nonce (12) | şifreli metin | etiket (16), base64. ChaCha20-Poly1305 (main/ikinci_ekran_sifre.js) ---------- */
function sifrele(anahtar, nesne) {
  return Buffer.from(SIFRE.muhurle(anahtar, crypto.randomBytes(12), Buffer.from(JSON.stringify(nesne), 'utf8'), SIFRE.EK)).toString('base64');
}
function sifreCoz(anahtar, metin) {
  const acik = SIFRE.coz(anahtar, Buffer.from(String(metin), 'base64'), SIFRE.EK);
  if (!acik) throw new Error('İleti açılamadı (anahtar ya da içerik tutmuyor).');
  return JSON.parse(Buffer.from(acik).toString('utf8'));
}

/* ---------- Yerel ağ adresleri: önce ev / ofis ağı, sanal bağdaştırıcılar sona ---------- */
const OZEL = (ip) => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
const SANAL = /virtual|vmware|vbox|virtualbox|hyper-v|vethernet|wsl|docker|loopback|tailscale|zerotier|bluetooth|vpn|tap-|tun/i;
function adresler(arayuzler = os.networkInterfaces()) {
  const l = [];
  Object.keys(arayuzler || {}).forEach((ad) => (arayuzler[ad] || []).forEach((a) => {
    const v4 = a && (a.family === 'IPv4' || a.family === 4);
    if (!v4 || a.internal || !a.address || /^169\.254\./.test(a.address)) return;
    l.push({ ip: a.address, puan: (OZEL(a.address) ? 0 : 2) + (SANAL.test(ad) ? 1 : 0), ad });
  }));
  return [...new Map(l.sort((a, b) => a.puan - b.puan || a.ad.localeCompare(b.ad)).map((x) => [x.ip, x])).values()].map((x) => x.ip);
}

function olustur({ kok, bildir = () => {}, bagla = '0.0.0.0' } = {}) {
  let sunucu = null; let yol = ''; let anahtar = null; let port = 0; let son = ''; let sira = 0; let kalp = null; let aciliyor = null;
  const istemciler = new Set();
  const onbellek = new Map();
  const dosya = (ad) => { if (!onbellek.has(ad)) onbellek.set(ad, fs.readFileSync(path.join(kok, ad))); return onbellek.get(ad); };
  const basliklar = (tur) => ({ 'Content-Type': tur, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP });
  const yanit = (res, kod, tur, govde = '') => { res.writeHead(kod, basliklar(tur)); res.end(govde); };
  const say = () => { try { bildir({ acik: !!sunucu, istemci: istemciler.size }); } catch { /* pencere kapanmış olabilir */ } };

  function akis(req, res) {
    if (istemciler.size >= SINIR.istemci) return yanit(res, 503, 'text/plain; charset=utf-8');
    res.writeHead(200, { ...basliklar('text/event-stream; charset=utf-8'), Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    if (son) res.write(`data: ${son}\n\n`);
    istemciler.add(res); say();
    const birak = () => { if (istemciler.delete(res)) say(); };
    req.on('close', birak); res.on('error', birak);
  }
  function istek(req, res) {
    try {
      if (req.method !== 'GET') return yanit(res, 405, 'text/plain; charset=utf-8');
      const adres = String(req.url || '').split('?')[0];
      if (adres === '/favicon.ico') { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      const parca = adres.split('/'); // "", yol, dosya
      const gelen = Buffer.from(String(parca[1] || ''));
      const beklenen = Buffer.from(yol);
      if (!yol || parca.length !== 3 || gelen.length !== beklenen.length || !crypto.timingSafeEqual(gelen, beklenen)) return yanit(res, 404, 'text/plain; charset=utf-8');
      switch (parca[2]) {
        case '': return yanit(res, 200, 'text/html; charset=utf-8', SAYFA);
        case 's.css': return yanit(res, 200, 'text/css; charset=utf-8', STIL);
        case 'i.js': return yanit(res, 200, 'text/javascript; charset=utf-8', dosya('main/ikinci_ekran_istemci.js'));
        case 'k.js': return yanit(res, 200, 'text/javascript; charset=utf-8', dosya('main/ikinci_ekran_sifre.js'));
        case 'a.js': return yanit(res, 200, 'text/javascript; charset=utf-8', dosya('renderer/goz_akis.js'));
        case 'akis': return akis(req, res);
        default: return yanit(res, 404, 'text/plain; charset=utf-8');
      }
    } catch (err) {
      console.error('[İkinci ekran]', err && err.message);
      try { yanit(res, 500, 'text/plain; charset=utf-8'); } catch { /* yanıt başlamış */ }
      return undefined;
    }
  }

  const bilgi = () => {
    if (!sunucu) return { acik: false, adresler: [], istemci: 0, port: 0 };
    const ipler = bagla === '127.0.0.1' ? ['127.0.0.1'] : adresler();
    return { acik: true, port, istemci: istemciler.size, adresler: ipler.map((ip) => `http://${ip}:${port}/${yol}/#${b64url(anahtar)}`) };
  };

  function ac() {
    if (sunucu) return Promise.resolve(bilgi());
    if (aciliyor) return aciliyor;
    aciliyor = new Promise((resolve, reject) => {
      const s = http.createServer(istek);
      // İsteğini bitirmeyen (yavaş başlık / gövde) bağlantı kapatılır; açık akış (SSE) bu sürelerden etkilenmez
      s.maxConnections = SINIR.baglanti; s.headersTimeout = 8000; s.requestTimeout = 10000; s.keepAliveTimeout = 5000; s.maxHeadersCount = 60;
      s.once('error', (err) => { aciliyor = null; reject(new Error(`İkinci ekran başlatılamadı: ${err && err.code ? err.code : err}`)); });
      s.listen(0, bagla, () => {
        sunucu = s; port = s.address().port; yol = b64url(crypto.randomBytes(16)); anahtar = crypto.randomBytes(32); son = ''; sira = 0;
        s.on('error', (err) => console.error('[İkinci ekran]', err && err.message));
        kalp = setInterval(() => { for (const r of istemciler) { try { r.write(': kalp\n\n'); } catch { istemciler.delete(r); } } }, SINIR.kalpMs);
        if (kalp.unref) kalp.unref();
        aciliyor = null; say();
        resolve(bilgi());
      });
    });
    return aciliyor;
  }

  function kapat() {
    const s = sunucu;
    clearInterval(kalp); kalp = null;
    for (const r of istemciler) { try { r.end(); } catch { /* zaten kapalı */ } }
    istemciler.clear();
    sunucu = null; yol = ''; port = 0; son = ''; sira = 0;
    if (anahtar) { anahtar.fill(0); anahtar = null; }
    if (s) { try { s.close(); if (typeof s.closeAllConnections === 'function') s.closeAllConnections(); } catch (err) { console.error('[İkinci ekran]', err && err.message); } }
    say();
    return bilgi();
  }

  // Arayüzden gelen son durum: temizlenir, şifrelenir, bağlı telefonlara yazılır. Yeni bağlanan telefon da son durumu alır
  function gonder(d) {
    if (!sunucu || !anahtar) return false;
    const t = temizDurum(d);
    if (!t) return false;
    t.s = ++sira;
    son = sifrele(anahtar, t);
    for (const r of istemciler) { try { r.write(`data: ${son}\n\n`); } catch { istemciler.delete(r); } }
    return true;
  }

  return { ac, kapat, gonder, durum: bilgi };
}

module.exports = { olustur, temizDurum, sifrele, sifreCoz, adresler, SINIR, CSP };
